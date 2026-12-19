// Server connection and session limits (central config). Moved unchanged from game.ts in the cleanup round.
// Lows (red-team 2026-12-14): cap open sockets per IP and per signed-in player.
export const MAX_SOCKETS_PER_IP = 20;
export const MAX_SOCKETS_PER_PLAYER = 5;
export const TOKEN_IDLE_MS = 30 * 86400000;
