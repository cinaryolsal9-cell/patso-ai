import { handleArchitectRequest, type ApiRequest, type ApiResponse } from '../_handlers.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleArchitectRequest(req, res);
}
