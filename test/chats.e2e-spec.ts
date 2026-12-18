import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FilesService } from '../src/modules/files/files.service';

interface LoginResponse {
  access_token: string;
}

interface ChatResponse {
  id: number;
  messages: { content: string; author: { id: number; username: string } }[];
}

interface MessageResponse {
  id: number;
  content: string;
  userId: number;
  chatId: number;
  createdAt: string;
}

interface JwtPayload {
  sub: number;
  username: string;
  iat: number;
  exp: number;
}

const TEST_ID = Math.random().toString(36).substring(2, 8);
const USERNAME_1 = `e2e_user1_${TEST_ID}`;
const USERNAME_2 = `e2e_user2_${TEST_ID}`;
const USERNAME_3 = `e2e_user3_${TEST_ID}`;

console.log('Test users:', { USERNAME_1, USERNAME_2, USERNAME_3 });

describe('Chats E2E Tests', () => {
  let app: INestApplication;
  let user1Token: string;
  let user2Token: string;
  let user3Token: string;
  let user1Id: number;
  let user2Id: number;
  let user3Id: number;
  let privateChatId: number;
  let groupChatId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Scenario 1: Private Chat', () => {
    it('should register test users', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ username: USERNAME_1, password: 'password123' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ username: USERNAME_2, password: 'password123' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ username: USERNAME_3, password: 'password123' })
        .expect(201);
    });

    it('should login users and get tokens and IDs', async () => {
      const response1 = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ username: USERNAME_1, password: 'password123' })
        .expect(201);

      const response2 = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ username: USERNAME_2, password: 'password123' })
        .expect(201);

      const response3 = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ username: USERNAME_3, password: 'password123' })
        .expect(201);

      user1Token = (response1.body as LoginResponse).access_token;
      user2Token = (response2.body as LoginResponse).access_token;
      user3Token = (response3.body as LoginResponse).access_token;

      const payload1 = JSON.parse(
        Buffer.from(user1Token.split('.')[1], 'base64').toString(),
      ) as JwtPayload;
      const payload2 = JSON.parse(
        Buffer.from(user2Token.split('.')[1], 'base64').toString(),
      ) as JwtPayload;
      const payload3 = JSON.parse(
        Buffer.from(user3Token.split('.')[1], 'base64').toString(),
      ) as JwtPayload;

      user1Id = payload1.sub;
      user2Id = payload2.sub;
      user3Id = payload3.sub;

      console.log('User IDs:', { user1Id, user2Id, user3Id });

      expect(user1Token).toBeDefined();
      expect(user2Token).toBeDefined();
      expect(user3Token).toBeDefined();
    });

    it('should create private chat', async () => {
      const response = await request(app.getHttpServer())
        .post('/chats/private')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ targetUserId: user2Id })
        .expect(201);

      privateChatId = (response.body as ChatResponse).id;
      expect(privateChatId).toBeDefined();
    });

    it('should send messages in private chat', async () => {
      await request(app.getHttpServer())
        .post(`/chats/${privateChatId}/messages`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ content: 'Привет от User1!' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/chats/${privateChatId}/messages`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ content: 'Привет от User2!' })
        .expect(201);
    });

    it('should get private chat messages', async () => {
      const response = await request(app.getHttpServer())
        .get(`/chats/${privateChatId}/messages`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);

      const messages = response.body as MessageResponse[];
      expect(messages).toHaveLength(2);
      expect(messages[0].content).toContain('Привет');
    });

    it('validates pagination for chat messages', async () => {
      for (const query of [
        'page=0',
        'page=-1',
        'limit=0',
        'limit=-1',
        'limit=101',
        'page=1.5',
        'page=9007199254740992',
        'page=9007199254740991&limit=100',
      ]) {
        await request(app.getHttpServer())
          .get(`/chats/${privateChatId}/messages?${query}`)
          .set('Authorization', `Bearer ${user1Token}`)
          .expect(400);
      }

      const response = await request(app.getHttpServer())
        .get(`/chats/${privateChatId}/messages?page=1&limit=1`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);
      expect(response.body).toHaveLength(1);

      await request(app.getHttpServer())
        .get(`/chats/${privateChatId}/messages?page=1&limit=100`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);
    });
  });

  describe('Scenario 2: Group Chat', () => {
    it('should create group chat', async () => {
      const response = await request(app.getHttpServer())
        .post('/chats/group')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({
          name: 'Тестовый групповой чат',
          participantIds: [user2Id, user3Id],
        })
        .expect(201);

      groupChatId = (response.body as ChatResponse).id;
      expect(groupChatId).toBeDefined();
    });

    it('should send messages in group chat', async () => {
      await request(app.getHttpServer())
        .post(`/chats/${groupChatId}/messages`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ content: 'Всем привет в групповом чате!' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/chats/${groupChatId}/messages`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ content: 'Привет! Рад быть здесь!' })
        .expect(201);
    });

    it('should add participant to group chat', async () => {
      await request(app.getHttpServer())
        .post(`/chats/${groupChatId}/participants`)
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ userId: user3Id })
        .expect(201);
    });

    it('should get group chat messages', async () => {
      const response = await request(app.getHttpServer())
        .get(`/chats/${groupChatId}/messages`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);

      const messages = response.body as MessageResponse[];
      expect(messages.length).toBeGreaterThan(0);
    });

    it('should get user chats list', async () => {
      const response = await request(app.getHttpServer())
        .get('/chats')
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);

      const chats = response.body as ChatResponse[];
      const privateChat = chats.find((chat) => chat.id === privateChatId);
      const groupChat = chats.find((chat) => chat.id === groupChatId);
      expect(privateChat?.messages).toHaveLength(1);
      expect(privateChat?.messages[0].content).toBe('Привет от User2!');
      expect(privateChat?.messages[0].author.id).toBe(user2Id);
      expect(groupChat?.messages).toHaveLength(1);
      expect(groupChat?.messages[0].content).toBe('Привет! Рад быть здесь!');

      const outsiderResponse = await request(app.getHttpServer())
        .get('/chats')
        .set('Authorization', `Bearer ${user3Token}`)
        .expect(200);
      expect(
        (outsiderResponse.body as ChatResponse[]).some(
          (chat) => chat.id === privateChatId,
        ),
      ).toBe(false);
    });
  });

  describe('Scenario 3: Security Checks', () => {
    it('validates chat and message access before saving an upload', async () => {
      const privateMessages = await request(app.getHttpServer())
        .get(`/chats/${privateChatId}/messages`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);
      const messageId = (privateMessages.body as MessageResponse[])[0].id;
      const saveFile = jest
        .spyOn(app.get(FilesService), 'saveFile')
        .mockResolvedValue({} as Awaited<ReturnType<FilesService['saveFile']>>);
      try {
        const upload = (token: string) =>
          request(app.getHttpServer())
            .post('/files/upload')
            .set('Authorization', `Bearer ${token}`)
            .attach('file', Buffer.from('test'), {
              filename: 'test.txt',
              contentType: 'text/plain',
            });

        await upload(user3Token)
          .field('chatId', String(privateChatId))
          .expect(404);
        await upload(user1Token)
          .field('messageId', String(messageId))
          .expect(400);
        await upload(user1Token)
          .field('chatId', String(groupChatId))
          .field('messageId', String(messageId))
          .expect(404);
        await upload(user1Token).field('chatId', '0').expect(400);
        await upload(user1Token).field('chatId', 'abc').expect(400);
        expect(saveFile).not.toHaveBeenCalled();

        await upload(user1Token)
          .field('chatId', String(privateChatId))
          .field('messageId', String(messageId))
          .expect(201);
        expect(saveFile).toHaveBeenCalledWith(
          expect.anything(),
          user1Id,
          privateChatId,
          messageId,
        );
        await upload(user1Token).expect(201);
      } finally {
        saveFile.mockRestore();
      }
    });

    it('checks chat membership before listing files', async () => {
      await request(app.getHttpServer())
        .get(`/files/chat/${privateChatId}`)
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/files/chat/${privateChatId}`)
        .set('Authorization', `Bearer ${user3Token}`)
        .expect(404);

      await request(app.getHttpServer())
        .get('/files/chat/999999999')
        .set('Authorization', `Bearer ${user1Token}`)
        .expect(404);
    });

    it('should not allow access to other user chat', async () => {
      await request(app.getHttpServer())
        .get(`/chats/${privateChatId}/messages`)
        .set('Authorization', `Bearer ${user3Token}`)
        .expect(403);
    });

    it('should not allow sending message to non-existent chat', async () => {
      await request(app.getHttpServer())
        .post('/chats/999/messages')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ content: 'Тестовое сообщение' })
        .expect(403);
    });
  });
});
