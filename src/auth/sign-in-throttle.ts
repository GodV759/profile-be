/**
 * Giới hạn đăng nhập theo IP: `SIGN_IN_RATE_LIMIT` lần (mặc định 5) mỗi 15 phút.
 * Đọc lúc có request vì decorator được đánh giá trước khi ConfigModule chạy.
 */
export const SIGN_IN_THROTTLE = {
  default: {
    limit: () => Number(process.env.SIGN_IN_RATE_LIMIT ?? 5),
    ttl: 15 * 60_000,
  },
};
