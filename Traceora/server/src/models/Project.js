const mongoose = require("mongoose");

const folderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    path: { type: String, required: true, trim: true, maxlength: 300 },
    parentPath: { type: String, trim: true, default: "", maxlength: 300 },
  },
  { _id: false }
);

const projectSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    projectName: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    projectNameLower: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    defaultLanguage: {
      type: String,
      enum: ["python", "javascript", "java", "cpp"],
      default: "javascript",
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
    },
    folders: {
      type: [folderSchema],
      default: [],
    },
    entryFilePath: {
      type: String,
      default: "",
    },
    lastOpenedFilePath: {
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

projectSchema.index({ userId: 1, projectNameLower: 1 }, { unique: true });
projectSchema.index({ userId: 1, updatedAt: -1 });

async function cascadeDeleteProjectFiles(filter) {
  if (!filter) return;
  const projects = await mongoose.model("Project").find(filter).select("_id").lean();
  if (projects.length === 0) return;
  const projectIds = projects.map((p) => p._id);
  await mongoose.model("File").deleteMany({ projectId: { $in: projectIds } });
}

projectSchema.pre("findOneAndDelete", async function () {
  await cascadeDeleteProjectFiles(this.getFilter());
});

projectSchema.pre("deleteOne", { document: false, query: true }, async function () {
  await cascadeDeleteProjectFiles(this.getFilter());
});

projectSchema.pre("deleteOne", { document: true, query: false }, async function () {
  await cascadeDeleteProjectFiles({ _id: this._id });
});

module.exports = mongoose.model("Project", projectSchema);
