import { handleEmbedRequest, type ApiRequest, type ApiResponse } from '../_handlers.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleEmbedRequest(req, res);
}
