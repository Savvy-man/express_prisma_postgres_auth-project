import Router from "express";
import {
  change_password,
  login,
  me,
  register,
  verifyEmail,
  resendOtp,
} from "../controllers/authControllers.js";
import { auth_middleware } from "../middlewares/authMiddleware.js";

export const authRoutes = Router();

authRoutes.post("/register", register);
authRoutes.post("/login", login);
authRoutes.post("/verify-email", verifyEmail);
authRoutes.post("/resend-otp", resendOtp);

// protected routes
authRoutes.get("/me", auth_middleware, me);
authRoutes.post("/change-password", auth_middleware, change_password);
