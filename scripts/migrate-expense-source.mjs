// Records where older expenses were added (`source`: "portal" or "telegram")
// for the ones it can tell. New expenses get it when they're created; this
// only fills documents that have none, and is safe to run again.
//
//   telegram: a saved Telegram draft still points at it (drafts are kept 30
//             days after saving), it kept the bot's default title, or its
//             receipt has the name the bot gives photos and unnamed files
//             (`telegram-photo-<date>.jpg`, `telegram-receipt-<date>.<ext>`).
//   portal:   created before a Telegram bot was ever connected, so it can't
//             have come from Telegram.
//
// Anything else stays without a source and shows no mark in the list.
import nextEnv from "@next/env"; // CommonJS: no named exports
import mongoose from "mongoose";

nextEnv.loadEnvConfig(process.cwd());
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI environment variable is required");

const TELEGRAM_DEFAULT_TITLE = "Expense via Telegram";
// The receipt names src/lib/telegram-bot.ts makes up when Telegram sends none.
const TELEGRAM_RECEIPT_NAME = /^telegram-(photo|receipt)-\d{4}-\d{2}-\d{2}\.[a-z]+$/;

await mongoose.connect(uri, { bufferCommands: false, autoIndex: false });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB connection is unavailable");
  const expenses = db.collection("expenses");
  const drafts = db.collection("telegramdrafts");
  const settings = db.collection("telegramsettings");
  const missing = { source: { $exists: false } };

  const savedDraftExpenses = await drafts.distinct("expense", { status: "saved", expense: { $ne: null } });
  const telegram = await expenses.updateMany(
    {
      ...missing,
      $or: [
        { _id: { $in: savedDraftExpenses } },
        { title: TELEGRAM_DEFAULT_TITLE },
        { receiptFilename: TELEGRAM_RECEIPT_NAME },
      ],
    },
    { $set: { source: "telegram" } }
  );

  const [firstBot] = await settings.find({}).sort({ createdAt: 1 }).limit(1).toArray();
  const portalFilter = firstBot?.createdAt
    ? { ...missing, createdAt: { $lt: firstBot.createdAt } }
    : missing;
  const portal = await expenses.updateMany(portalFilter, { $set: { source: "portal" } });

  const unknown = await expenses.countDocuments(missing);
  console.log(
    `Expense source backfilled: ${telegram.modifiedCount} from Telegram, ${portal.modifiedCount} from the portal, ` +
      `${unknown} left unknown.`
  );
} finally {
  await mongoose.disconnect();
}
