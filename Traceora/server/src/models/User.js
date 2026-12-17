const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 32,
      match: /^[a-zA-Z0-9_-]+$/,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 120,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    profile: {
      fullName: { type: String, trim: true, maxlength: 80, default: "" },
      bio: { type: String, trim: true, maxlength: 240, default: "" },
      avatarColor: {
        type: String,
        trim: true,
        maxlength: 16,
        default: "#007acc",
        match: /^#[0-9a-fA-F]{6}$/,
      },
    },
    accountStatus: {
      type: String,
      enum: ["active", "suspended"],
      default: "active",
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.tokenVersion;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ username: 1 });

async function cascadeDeleteUserData(filter) {
  if (!filter) return;
  const users = await mongoose.model("User").find(filter).select("_id").lean();
  if (users.length === 0) return;
  const userIds = users.map((u) => u._id);
  await Promise.all([
    mongoose.model("File").deleteMany({ userId: { $in: userIds } }),
    mongoose.model("Project").deleteMany({ userId: { $in: userIds } }),
    mongoose.model("Session").deleteMany({ userId: { $in: userIds } }),
    mongoose.model("PasswordResetToken").deleteMany({ userId: { $in: userIds } }),
  ]);
}

userSchema.pre("findOneAndDelete", async function () {
  await cascadeDeleteUserData(this.getFilter());
});

userSchema.pre("deleteOne", { document: false, query: true }, async function () {
  await cascadeDeleteUserData(this.getFilter());
});

userSchema.pre("deleteOne", { document: true, query: false }, async function () {
  await cascadeDeleteUserData({ _id: this._id });
});

module.exports = mongoose.model("User", userSchema);
