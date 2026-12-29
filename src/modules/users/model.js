import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required() { return this.role === 'ADMIN'; },
      select: false,
    },
    role: {
      type: String,
      enum: ['CUSTOMER', 'ADMIN'],
      default: 'CUSTOMER',
      index: true,
    },
    phone: { type: String, trim: true },
    phoneVerified: { type: Boolean, default: false },
    pendingPhone: { type: String, default: '', trim: true },
    isActive: { type: Boolean, default: true },
    emailVerified: { type: Boolean, default: false },
    avatar: { type: String, default: '' },
    refreshTokenHash: { type: String, default: '' },
    resetPasswordToken: { type: String, default: '' },
    resetPasswordExpires: { type: Date },
    verificationToken: { type: String, default: '' },
    verificationTokenExpires: { type: Date },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);

userSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: { email: { $type: 'string' } },
    name: 'email_unique_when_present',
  },
);

userSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phoneVerified: true, phone: { $type: 'string' } } },
);

const User = mongoose.model('User', userSchema);

export default User;
