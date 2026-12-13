import type { PteroHttp } from './http';
import type { PteroClient, PteroListResponse, PteroUserAttributes } from './types';

/** `POST /users` response; tolerates both wrapped and bare shapes. */
type PteroCreatedUserResponse = PteroUserAttributes & { attributes?: PteroUserAttributes };

export function createUserOps(
  http: PteroHttp,
): Pick<PteroClient, 'createUser' | 'updateUser' | 'deleteUser' | 'fetchAllUsers' | 'getUser' | 'findUserByEmail'> {
  const { appGet, appPost, appPatch, appDelete } = http;

  return {
    async createUser(payload) {
      const json = await appPost<PteroCreatedUserResponse>('/users', payload);
      return { id: json?.attributes?.id ?? json?.id };
    },
    async updateUser(id, payload) {
      await appPatch(`/users/${id}`, payload);
    },
    async fetchAllUsers() {
      const users: PteroUserAttributes[] = [];
      let page = 1;
      let pages = 1;
      while (page <= pages) {
        const json = await appGet<PteroListResponse<PteroUserAttributes>>(`/users?page=${page}&per_page=100`);
        users.push(...(json?.data?.map((entry) => entry.attributes) ?? []));
        pages = Math.max(1, Number(json.meta?.pagination?.total_pages ?? 1));
        if (!Number.isInteger(pages) || pages > 10_000) throw new Error('Invalid panel pagination');
        page++;
      }
      return users;
    },
    async getUser(id) {
      const data = await appGet<{ attributes: PteroUserAttributes }>(`/users/${id}`);
      return data.attributes;
    },
    async findUserByEmail(email) {
      const data = await appGet<PteroListResponse<PteroUserAttributes>>(
        `/users?filter[email]=${encodeURIComponent(email)}&per_page=100`,
      );
      return (
        data.data?.map((item) => item.attributes).find((user) => user.email?.toLowerCase() === email.toLowerCase()) ??
        null
      );
    },
    async deleteUser(id) {
      await appDelete(`/users/${id}`);
    },
  };
}
