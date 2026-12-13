import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ChatsService } from './chats.service';
import { Chat } from './entity/chats.entity';
import { JWT_SECRET } from '../../config/constants';

interface SocketWithUserData extends Socket {
  data: {
    userId: number;
  };
}

interface JwtPayload {
  sub: number;
  username: string;
}

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  },
})
export class ChatsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(ChatsGateway.name);

  constructor(
    private jwtService: JwtService,
    private chatsService: ChatsService,
  ) {}

  private connectedUsers = new Map<number, string>();

  async handleConnection(socket: SocketWithUserData): Promise<void> {
    try {
      const auth = socket.handshake.auth as { token?: unknown };
      const token = typeof auth.token === 'string' ? auth.token : undefined;

      if (!token) {
        socket.disconnect();
        return;
      }

      const payload = this.jwtService.verify<JwtPayload>(token, {
        secret: JWT_SECRET,
      });

      const userId = payload.sub;

      this.connectedUsers.set(userId, socket.id);
      socket.data.userId = userId;
      await socket.join(`user_${userId}`);

      const userChats = await this.chatsService.getUserChatIds(userId);
      userChats.forEach((chat) => {
        socket.join(`chat_${chat.id}`);
      });

      this.logger.log(`User ${userId} connected`);
    } catch {
      socket.disconnect();
    }
  }

  handleDisconnect(socket: SocketWithUserData): void {
    if (socket.data.userId) {
      this.connectedUsers.delete(socket.data.userId);
      this.logger.log(`User ${socket.data.userId} disconnected`);
    }
  }

  removeParticipantFromRooms(chatId: number, userId: number): void {
    const userRoom = `user_${userId}`;
    const chatRoom = `chat_${chatId}`;
    this.server.in(userRoom).socketsLeave(chatRoom);
    this.server.of('/calls').in(userRoom).socketsLeave(chatRoom);
  }

  @SubscribeMessage('join_chat')
  async handleJoinChat(
    socket: SocketWithUserData,
    chatId: number,
  ): Promise<void> {
    try {
      await this.chatsService.assertParticipant(chatId, socket.data.userId);
      socket.join(`chat_${chatId}`);
    } catch {
      // доступ запрещён - молча игнорируем join
    }
  }

  @SubscribeMessage('leave_chat')
  handleLeaveChat(socket: Socket, chatId: number): void {
    socket.leave(`chat_${chatId}`);
  }

  @SubscribeMessage('send_message')
  async handleMessage(
    socket: SocketWithUserData,
    data: { chatId: number; content: string },
  ): Promise<{ success: boolean; message?: unknown; error?: string }> {
    try {
      const userId = socket.data.userId;
      const message = await this.chatsService.sendMessage(
        data.chatId,
        userId,
        data.content,
      );

      this.server.to(`chat_${data.chatId}`).emit('new_message', message);

      return { success: true, message };
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      return { success: false, error: errorMessage };
    }
  }

  @SubscribeMessage('typing_start')
  async handleTypingStart(
    socket: SocketWithUserData,
    chatId: number,
  ): Promise<void> {
    const userId = socket.data.userId;
    try {
      await this.chatsService.assertParticipant(chatId, userId);
      socket.to(`chat_${chatId}`).emit('user_typing', { userId, typing: true });
    } catch {
      return;
    }
  }

  @SubscribeMessage('typing_stop')
  async handleTypingStop(
    socket: SocketWithUserData,
    chatId: number,
  ): Promise<void> {
    const userId = socket.data.userId;
    try {
      await this.chatsService.assertParticipant(chatId, userId);
      socket
        .to(`chat_${chatId}`)
        .emit('user_typing', { userId, typing: false });
    } catch {
      return;
    }
  }

  notifyNewChat(chat: Chat): void {
    chat.participants.forEach((participant) => {
      const socketId = this.connectedUsers.get(participant.id);
      if (socketId) {
        this.server.to(socketId).emit('new_chat', chat);
        this.server.to(socketId).socketsJoin(`chat_${chat.id}`);
      }
    });
  }
}
