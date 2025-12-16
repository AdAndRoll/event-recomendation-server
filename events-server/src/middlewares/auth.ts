import { Request, Response, NextFunction } from "express";
import { supabase } from "../db/supabase";

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({ error: "Missing Authorization header" });
    }

    const token = authHeader.replace("Bearer ", "");

    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      return res.status(401).json({ error: "Invalid token" });
    }

    // ✅ теперь TS знает про req.user
    req.user = data.user;

    next();
  } catch (err) {
    console.error("❌ Auth middleware error:", err);
    res.status(401).json({ error: "Unauthorized" });
  }
}
