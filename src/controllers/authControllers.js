import { prisma } from "../config/db.js";
import bcrypt from "bcrypt";
import { generate_jwt } from "../middlewares/authMiddleware.js";
import { messenger } from "../config/email.js";

export const register = async (req, res) => {
  console.log("➡️ Hey! The register route was successfully triggered! Body:", req.body);

  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ msg: "Please provide name, email and password" });
    }

    const exist_user = await prisma.user.findUnique({ where: { email } });
    if (exist_user)
      return res.status(400).json({ message: "user already exist" });

    // Hash the password
    const hashed_password = await bcrypt.hash(password, 5);

    // Generate 6-digit OTP & 15-minute expiry
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const codeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    // Save unverified user + OTP to DB
    const newUser = await prisma.user.create({
      data: {
        name,
        email,
        password: hashed_password,
        isVerified: false,
        verificationCode: otpCode,
        codeExpiresAt,
      },
    });

    // Send OTP using your existing messenger
    messenger.sendMail(
      {
        to: email,
        subject: "Verify Your Account - Verification Code",
        text: `Hello ${name}, your verification code is: ${otpCode}. It expires in 15 minutes.`,
        html: `
          <div style="font-family: sans-serif; max-width: 480px; margin: auto;">
            <h2>Hello ${name},</h2>
            <p>Your account has been registered. Use the 6-digit verification code below to activate your account and get your access token:</p>
            <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px; background: #f1f5f9; text-align: center; border-radius: 8px;">
              ${otpCode}
            </div>
            <p style="color: #64748b; font-size: 12px; margin-top: 16px;">This code expires in 15 minutes.</p>
          </div>
        `,
      },
      (err, info) => {
        if (err) {
          console.log("📧 Preview Email URL:", nodemailer.getTestMessageUrl(info));
        
        } else {
          console.log("📧 Email status:", info);
        }
      }
    );

    return res.status(201).json({
      message: "created. Please verify your email with the code sent.",
      requiresVerification: true,
      email: newUser.email,
      data: newUser,
    });
  } catch (error) {
    console.dir(error, { depth: null });
    return res.status(500).json({
      message: "Internal Server Error",
      errorDetail: error.message || String(error),
    });
  }
};

// NEW: Verify Email with 6-digit OTP and issue JWT token
export const verifyEmail = async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ message: "Please provide email and verification code" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.isVerified) {
      const token = await generate_jwt({ user_id: user.id });
      return res.status(200).json({ message: "Email already verified", token });
    }

    if (user.verificationCode !== String(code).trim()) {
      return res.status(400).json({ message: "Invalid verification code" });
    }

    if (user.codeExpiresAt && new Date() > new Date(user.codeExpiresAt)) {
      return res.status(400).json({ message: "Verification code has expired. Request a new one." });
    }

    // Mark user verified and clear OTP
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationCode: null,
        codeExpiresAt: null,
      },
    });

    // Issue JWT token using your existing generate_jwt helper
    const token = await generate_jwt({ user_id: updatedUser.id });

    return res.status(200).json({
      message: "Email verified successfully",
      token,
      data: updatedUser,
    });
  } catch (error) {
    console.log("[/verify-email] error:", error.message);
    return res.status(500).json({ message: "Internal Server Error", error: error.message });
  }
};

// NEW: Resend OTP code
export const resendOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.isVerified) return res.status(400).json({ message: "Account is already verified" });

    const newOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const codeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { verificationCode: newOtp, codeExpiresAt },
    });

    messenger.sendMail({
      to: email,
      subject: "New Verification Code",
      text: `Hello ${user.name}, your new verification code is: ${newOtp}.`,
    });

    return res.status(200).json({ message: "New verification code sent to your email" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to resend code", error: error.message });
  }
};

// login endpoint
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res
        .status(400)
        .json({ msg: "Please provide, email and password" });
    }

    const exist_user = await prisma.user.findUnique({ where: { email } });
    if (!exist_user)
      return res.status(400).json({ message: "invalid credentials 1" });

    const is_password_match = await bcrypt.compare(
      password,
      exist_user.password
    );
    if (!is_password_match)
      return res.status(400).json({ message: "invalid credentials 2" });

    // Block login until email is verified
    if (!exist_user.isVerified) {
      return res.status(403).json({
        message: "Please verify your email before logging in.",
        requiresVerification: true,
        email: exist_user.email,
      });
    }

    const token = await generate_jwt({ user_id: exist_user.id });
    return res.status(200).json({ token });
  } catch (error) {
    console.log("[/login] error: ", error.message);
    res.status(500).json({ message: "Internal Server Error", error: error.message });
  }
};

// auth user profile
export const me = async (req, res) => {
  try {
    const user_id = req.user_id;
    const user = await prisma.user.findUnique({
      where: { id: user_id },
    });
    if (!user) return res.sendStatus(404);

    return res
      .status(200)
      .json({ message: "user retrieved successfully", data: user });
  } catch (error) {
    console.log("[auth/me] error occured: ", error.message);
    return res.sendStatus(500);
  }
};

// change password
export const change_password = async (req, res) => {
  try {
    const user_id = req.user_id;
    if (!user_id) return res.sendStatus(401);

    // const user = await prisma.user.findUnique({ where: { id: user_id } });
    // if (!user) return res.sendStatus(404);

    const new_password = req.body.password;
    if (!new_password)
      return res.status(400).json({ message: "password field is required" });

    const hashed_password = await bcrypt.hash(new_password, 5);

    // modify the user password
    const new_user = await prisma.user.update({
      where: {
        id: user_id,
      },
      data: {
        password: hashed_password,
      },
    });

    return res.sendStatus(200);
  } catch (error) {
    console.log("[auth/change_password] error occured: ", error.message);
    return res.sendStatus(500);
  }
};
