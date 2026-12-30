import { constants, setPriority } from "node:os";

// Windows bóp xung các tiến trình chạy nền: cùng một bài test chậm gấp 10 lần rồi chết vì hết giờ. Mức này thì không bị bóp.
try { setPriority(constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* không được phép thì chạy chậm hơn, kết quả vẫn đúng */ }
