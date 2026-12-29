import mongoose from 'mongoose';

const mobileAuthChallengeSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, trim: true, unique: true },
    otpHash: { type: String, required: true, select: false },
    salt: { type: String, required: true, select: false },
    attempts: { type: Number, default: 0, min: 0 },
    otpExpiresAt: { type: Date, required: true, index: true },
    resendAvailableAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

mobileAuthChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('MobileAuthChallenge', mobileAuthChallengeSchema);
