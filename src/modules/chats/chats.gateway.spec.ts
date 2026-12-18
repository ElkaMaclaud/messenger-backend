import { JwtService } from '@nestjs/jwt';
import { ChatsGateway } from './chats.gateway';
import { ChatsService } from './chats.service';
import { Server } from 'socket.io';
import { Chat } from './entity/chats.entity';

describe('ChatsGateway join_chat', () => {
  it('joins only when the user is a chat participant', async () => {
    const assertParticipant = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Access denied'));
    const gateway = new ChatsGateway(
      {} as JwtService,
      { assertParticipant } as unknown as ChatsService,
    );
    const socket = {
      data: { userId: 7 },
      join: jest.fn(),
    } as unknown as Parameters<ChatsGateway['handleJoinChat']>[0];

    await gateway.handleJoinChat(socket, 42);
    await gateway.handleJoinChat(socket, 43);

    expect(assertParticipant).toHaveBeenNthCalledWith(1, 42, 7);
    expect(assertParticipant).toHaveBeenNthCalledWith(2, 43, 7);
    expect(socket.join).toHaveBeenCalledTimes(1);
    expect(socket.join).toHaveBeenCalledWith('chat_42');
  });
});

describe('ChatsGateway new chat notification', () => {
  it('sends notifications and joins every connection in each participant room', () => {
    const gateway = new ChatsGateway({} as JwtService, {} as ChatsService);
    const emit = jest.fn();
    const socketsJoin = jest.fn();
    const to = jest.fn().mockReturnValue({ emit, socketsJoin });
    gateway.server = { to } as unknown as Server;
    const chat = { id: 42, participants: [{ id: 7 }, { id: 8 }] } as Chat;

    gateway.notifyNewChat(chat);

    expect(to.mock.calls).toEqual([['user_7'], ['user_8']]);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith('new_chat', chat);
    expect(socketsJoin).toHaveBeenCalledTimes(2);
    expect(socketsJoin).toHaveBeenCalledWith('chat_42');
  });
});

describe('ChatsGateway participant removal', () => {
  it('joins a personal room on connection', async () => {
    const gateway = new ChatsGateway(
      {
        verify: jest.fn().mockReturnValue({ sub: 7 }),
      } as unknown as JwtService,
      {
        getUserChatIds: jest.fn().mockResolvedValue([{ id: 42 }]),
      } as unknown as ChatsService,
    );
    const socket = {
      id: 'socket-1',
      data: {},
      handshake: { auth: { token: 'token' } },
      join: jest.fn(),
      disconnect: jest.fn(),
    } as unknown as Parameters<ChatsGateway['handleConnection']>[0];

    await gateway.handleConnection(socket);

    expect(socket.join).toHaveBeenCalledWith('user_7');
    expect(socket.join).toHaveBeenCalledWith('chat_42');
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('removes the user from the chat room in both namespaces', () => {
    const gateway = new ChatsGateway({} as JwtService, {} as ChatsService);
    const chatLeave = jest.fn();
    const callsLeave = jest.fn();
    const callsIn = jest.fn().mockReturnValue({ socketsLeave: callsLeave });
    const serverIn = jest.fn().mockReturnValue({ socketsLeave: chatLeave });
    const of = jest.fn().mockReturnValue({ in: callsIn });
    gateway.server = { in: serverIn, of } as unknown as Server;

    gateway.removeParticipantFromRooms(42, 7);

    expect(serverIn).toHaveBeenCalledWith('user_7');
    expect(of).toHaveBeenCalledWith('/calls');
    expect(callsIn).toHaveBeenCalledWith('user_7');
    expect(chatLeave).toHaveBeenCalledWith('chat_42');
    expect(callsLeave).toHaveBeenCalledWith('chat_42');
  });
});

describe('ChatsGateway typing events', () => {
  it.each([
    ['handleTypingStart', true],
    ['handleTypingStop', false],
  ] as const)(
    '%s only broadcasts for chat participants',
    async (handler, typing) => {
      const assertParticipant = jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('Access denied'));
      const gateway = new ChatsGateway(
        {} as JwtService,
        { assertParticipant } as unknown as ChatsService,
      );
      const emit = jest.fn();
      const socket = {
        data: { userId: 7 },
        to: jest.fn().mockReturnValue({ emit }),
      } as unknown as Parameters<ChatsGateway['handleTypingStart']>[0];

      await gateway[handler](socket, 42);
      await gateway[handler](socket, 43);

      expect(assertParticipant).toHaveBeenNthCalledWith(1, 42, 7);
      expect(assertParticipant).toHaveBeenNthCalledWith(2, 43, 7);
      expect(socket.to).toHaveBeenCalledTimes(1);
      expect(socket.to).toHaveBeenCalledWith('chat_42');
      expect(emit).toHaveBeenCalledWith('user_typing', { userId: 7, typing });
    },
  );
});
