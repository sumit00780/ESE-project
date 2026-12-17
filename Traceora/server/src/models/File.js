const mongoose = require("mongoose");

const fileSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    filePath: {
      type: String,
      required: true,
      trim: true,
      maxlength: 400,
    },
    parentFolder: {
      type: String,
      trim: true,
      default: "",
      maxlength: 300,
    },
    language: {
      type: String,
      enum: ["python", "javascript", "java", "cpp", "auxiliary"],
      required: true,
    },
    category: {
      type: String,
      enum: ["source", "auxiliary"],
      default: "source",
    },
    executable: {
      type: Boolean,
      default: true,
    },
    sourceCode: {
      type: String,
      default: "",
    },
    revision: {
      type: Number,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
  }
);

fileSchema.index({ projectId: 1, filePath: 1 }, { unique: true });
fileSchema.index({ userId: 1, projectId: 1 });

module.exports = mongoose.model("File", fileSchema);
