import request from 'supertest';
import type { App } from 'supertest/types.js';

export async function authHeader(server: App) {
  const email = `e2e-${Date.now()}-${Math.random().toString(16).slice(2)}@atomix.test`;
  const registered = await request(server).post('/auth/register').send({
    name: 'Teste',
    email,
    password: 'password1',
    confirmPassword: 'password1',
  });
  const profileId = registered.body.profiles[0].id as string;
  const selected = await request(server)
    .post('/auth/select-profile')
    .set('Authorization', `Bearer ${registered.body.token}`)
    .send({ profileId });
  return {
    Authorization: `Bearer ${selected.body.token as string}`,
  };
}

export function withAuth(server: App, auth: { Authorization: string }) {
  return {
    get(url: string) {
      return request(server).get(url).set(auth);
    },
    post(url: string) {
      return request(server).post(url).set(auth);
    },
    patch(url: string) {
      return request(server).patch(url).set(auth);
    },
  };
}
