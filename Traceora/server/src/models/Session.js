const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    csrfToken: {
      type: String,
      required: true,
    },
    userTokenVersion: {
      type: Number,
      required: true,
      default: 0,
    },
    userAgent: {
      type: String,
      default: "",
      maxlength: 300,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revoked: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, revoked: 1 });

module.exports = mongoose.model("Session", sessionSchema);
