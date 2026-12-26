// Обёртка маршрута: вся логика — в lib/handler.js (диспетчер по пути).
import handler from '../lib/handler.js';
export default handler;
export const config = { api: { bodyParser: false } };
