import { JwtService } from '@nestjs/jwt';
import { ChatsGateway } from './chats.gateway';
import { ChatsService } from './chats.service';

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
