import teacherHistory from "./routes/teacherHistory";
import studentRoutes from "./routes/studentRoutes";
import {requireStudent} from "./services/authService";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { getGeminiModel } from "../lib/gemini.cjs";
import evaluationRoutes from "./routes/evaluationRoutes";
import { currentAccount, signup, login, logout, requireTeacher } from "./services/authService";

const app = express();
const frontendOrigin = process.env.FRONTEND_ORIGIN || "http://localhost:5173";
app.use(
  cors({ origin: frontendOrigin, credentials: true }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const origin = req.get("Origin");
  if (req.method === "POST" && origin && origin !== frontendOrigin && origin !== req.protocol+"://"+req.get("host")) {
    return res.status(403).json({ message: "Request origin is not allowed." });
  }
  return next();
});
app.use(express.json({ limit: "512kb" }));
app.get("/api/health", (_req, res) =>
  res.json({
    success: true,
    message: "Automated Evaluation API is running",
    provider: "gemini",
    model: getGeminiModel(),
  }),
);
app.post("/api/auth/signup", signup);
app.post("/api/auth/login", login);
app.get("/api/auth/session", currentAccount);
app.post("/api/auth/logout", logout);
app.use("/api/student",requireStudent,studentRoutes);
app.use("/api/teacher",requireTeacher,teacherHistory);
app.use("/api", requireTeacher, evaluationRoutes);
app.use(
  (
    error: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error(error);
    res
      .status(500)
      .json({
        success: false,
        message: error.message || "Internal server error",
      });
  },
);
app.listen(process.env.PORT || 5001, () =>
  console.log(`API running on port ${process.env.PORT || 5001}`),
);
