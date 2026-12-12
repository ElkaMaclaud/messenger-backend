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
