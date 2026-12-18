import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Chat, ChatType } from './entity/chats.entity';
import { MessageResponse } from './dto/chats.dto';
import { Message } from './entity/message.entity';
import { User } from '../users/user.entity/user.entity';

const publicUserFields = (alias: string): string[] => [
  `${alias}.id`,
  `${alias}.username`,
];

@Injectable()
export class ChatsService {
  constructor(
    @InjectRepository(Chat)
    private chatRepository: Repository<Chat>,
    @InjectRepository(Message)
    private messageRepository: Repository<Message>,
    @InjectRepository(User)
    private userRepository: Repository<User>,
  ) {}

  async createPrivateChat(userId: number, targetUserId: number): Promise<Chat> {
    if (userId === targetUserId) {
      throw new ForbiddenException('Cannot create chat with yourself');
    }

    const [user, targetUser] = await Promise.all([
      this.userRepository.findOne({ where: { id: userId } }),
      this.userRepository.findOne({ where: { id: targetUserId } }),
    ]);

    if (!user || !targetUser) {
      throw new NotFoundException('User not found');
    }

    const existingChat = await this.chatRepository
      .createQueryBuilder('chat')
      .innerJoin('chat.participants', 'user1', 'user1.id = :userId', { userId })
      .innerJoin('chat.participants', 'user2', 'user2.id = :targetUserId', {
        targetUserId,
      })
      .where('chat.type = :type', { type: ChatType.PRIVATE })
      .getOne();

    if (existingChat) {
      return existingChat;
    }

    const chat = this.chatRepository.create({
      type: ChatType.PRIVATE,
      participants: [user, targetUser],
    });

    return this.chatRepository.save(chat);
  }

  async createGroupChat(
    creatorId: number,
    name: string,
    participantIds: number[],
  ): Promise<Chat> {
    const creator = await this.userRepository.findOne({
      where: { id: creatorId },
    });
    if (!creator) {
      throw new NotFoundException('Creator not found');
    }

    const participants = await this.userRepository.findBy({
      id: In(participantIds),
    });
    participants.push(creator);

    const chat = this.chatRepository.create({
      type: ChatType.GROUP,
      name,
      participants,
    });

    return this.chatRepository.save(chat);
  }

  async getUserChats(userId: number): Promise<Chat[]> {
    const latestMessage = this.messageRepository
      .createQueryBuilder('latestMessage')
      .select('latestMessage.id')
      .where('latestMessage.chat = chat.id')
      .orderBy('latestMessage.createdAt', 'DESC')
      .addOrderBy('latestMessage.id', 'DESC')
      .limit(1)
      .getQuery();

    return this.chatRepository
      .createQueryBuilder('chat')
      .innerJoin('chat.participants', 'member', 'member.id = :userId', {
        userId,
      })
      .leftJoin('chat.participants', 'participants')
      .addSelect(publicUserFields('participants'))
      .leftJoinAndSelect(
        'chat.messages',
        'messages',
        `messages.id = (${latestMessage})`,
      )
      .leftJoin('messages.author', 'author')
      .addSelect(publicUserFields('author'))
      .getMany();
  }

  async getUserChatIds(userId: number): Promise<Chat[]> {
    return this.chatRepository
      .createQueryBuilder('chat')
      .select('chat.id')
      .innerJoin('chat.participants', 'member', 'member.id = :userId', {
        userId,
      })
      .getMany();
  }

  async assertParticipant(chatId: number, userId: number): Promise<void> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .select('chat.id')
      .innerJoin('chat.participants', 'member', 'member.id = :userId', {
        userId,
      })
      .where('chat.id = :chatId', { chatId })
      .getOne();

    if (!chat) {
      throw new NotFoundException('Chat not found or access denied');
    }
  }

  async assertMessageInChat(messageId: number, chatId: number): Promise<void> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId, chat: { id: chatId } },
      select: { id: true },
    });

    if (!message) {
      throw new NotFoundException('Message not found in this chat');
    }
  }

  async getChat(chatId: number, userId: number): Promise<Chat> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .innerJoin('chat.participants', 'member', 'member.id = :userId', {
        userId,
      })
      .leftJoin('chat.participants', 'participants')
      .addSelect(publicUserFields('participants'))
      .leftJoinAndSelect('chat.messages', 'messages')
      .leftJoin('messages.author', 'author')
      .addSelect(publicUserFields('author'))
      .where('chat.id = :chatId', { chatId })
      .getOne();

    if (!chat) {
      throw new NotFoundException('Chat not found or access denied');
    }

    return chat;
  }

  async getChatMessages(
    chatId: number,
    userId: number,
    page: number = 1,
    limit: number = 50,
  ): Promise<Message[]> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .leftJoinAndSelect('chat.participants', 'participants')
      .where('chat.id = :chatId', { chatId })
      .andWhere('participants.id = :userId', { userId })
      .getOne();

    if (!chat) {
      throw new ForbiddenException('Access denied to this chat');
    }

    return this.messageRepository
      .createQueryBuilder('message')
      .leftJoin('message.author', 'author')
      .addSelect(publicUserFields('author'))
      .where('message.chat.id = :chatId', { chatId })
      .orderBy('message.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();
  }

  async sendMessage(
    chatId: number,
    userId: number,
    content: string,
  ): Promise<MessageResponse> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .leftJoinAndSelect('chat.participants', 'participants')
      .where('chat.id = :chatId', { chatId })
      .andWhere('participants.id = :userId', { userId })
      .getOne();

    if (!chat) {
      throw new ForbiddenException('You are not a participant of this chat');
    }

    const author = await this.userRepository.findOne({ where: { id: userId } });
    if (!author) {
      throw new NotFoundException('User not found');
    }

    const message = this.messageRepository.create({
      content,
      author,
      chat,
    });

    const saved = await this.messageRepository.save(message);

    return {
      id: saved.id,
      chatId: chat.id,
      content: saved.content,
      author: { id: author.id, username: author.username },
      isEdited: saved.isEdited,
      replyToId: saved.replyToId ?? null,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  async addParticipant(
    chatId: number,
    adminId: number,
    userId: number,
  ): Promise<Chat> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .leftJoinAndSelect('chat.participants', 'participants')
      .where('chat.id = :chatId', { chatId })
      .getOne();

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    const isAdminParticipant = chat.participants.some((p) => p.id === adminId);
    if (!isAdminParticipant) {
      throw new ForbiddenException('Only chat participants can add members');
    }

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const isAlreadyParticipant = chat.participants.some((p) => p.id === userId);
    if (!isAlreadyParticipant) {
      chat.participants.push(user);
      return this.chatRepository.save(chat);
    }

    return chat;
  }

  async removeParticipant(
    chatId: number,
    adminId: number,
    targetUserId: number,
  ): Promise<Chat> {
    const chat = await this.chatRepository
      .createQueryBuilder('chat')
      .leftJoinAndSelect('chat.participants', 'participants')
      .where('chat.id = :chatId', { chatId })
      .getOne();

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    const isAdminParticipant = chat.participants.some((p) => p.id === adminId);
    if (!isAdminParticipant) {
      throw new ForbiddenException('Only chat participants can remove members');
    }

    chat.participants = chat.participants.filter((p) => p.id !== targetUserId);
    return this.chatRepository.save(chat);
  }
}
