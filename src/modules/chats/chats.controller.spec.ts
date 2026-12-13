import { ChatsController } from './chats.controller';
import { ChatsGateway } from './chats.gateway';
import { ChatsService } from './chats.service';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type';

describe('ChatsController participant removal', () => {
  it('removes sockets only after membership is removed successfully', async () => {
    const chat = { id: 42 };
    const removeParticipant = jest
      .fn()
      .mockResolvedValueOnce(chat)
      .mockRejectedValueOnce(new Error('Access denied'));
    const removeParticipantFromRooms = jest.fn();
    const controller = new ChatsController(
      { removeParticipant } as unknown as ChatsService,
      { removeParticipantFromRooms } as unknown as ChatsGateway,
    );
    const req = { user: { id: 1 } } as AuthenticatedRequest;

    await expect(controller.removeParticipant(42, 7, req)).resolves.toBe(chat);
    await expect(controller.removeParticipant(42, 8, req)).rejects.toThrow(
      'Access denied',
    );

    expect(removeParticipant).toHaveBeenCalledWith(42, 1, 7);
    expect(removeParticipantFromRooms).toHaveBeenCalledTimes(1);
    expect(removeParticipantFromRooms).toHaveBeenCalledWith(42, 7);
  });
});
