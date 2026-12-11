const mongoose = require("mongoose");

function sanitizeErrorMessage(error) {
  const message = error && error.message ? error.message : String(error || "Unknown error");
  return message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted-uri]");
}

function classifyMongoError(error) {
  const message = sanitizeErrorMessage(error);
  const lower = message.toLowerCase();
  const code = error && (error.code || error.codeName);

  if (
    lower.includes("bad auth") ||
    lower.includes("authentication failed") ||
    code === 18 ||
    code === 8000
  ) {
    return "MongoDB authentication failed. The database username or password in MONGODB_URI was rejected. URL-encode any reserved characters in the password. The application will not print those values.";
  }
  if (
    lower.includes("whitelist") ||
    lower.includes("network access") ||
    (lower.includes("ip") && (lower.includes("not") || lower.includes("allow")))
  ) {
    return "MongoDB Atlas rejected the connection because this computer's IP address is not allowed. In Atlas, open Network Access and add the current IP address.";
  }
  if (
    lower.includes("enotfound") ||
    lower.includes("querysrv") ||
    lower.includes("getaddrinfo") ||
    lower.includes("eai_again")
  ) {
    return "MongoDB host lookup failed. Check the cluster host in MONGODB_URI and this computer's network connection.";
  }
  if (lower.includes("timed out") || lower.includes("server selection") || lower.includes("etimedout")) {
    return "Could not reach the MongoDB Atlas cluster before the timeout. The usual causes are a paused cluster, a blocked IP address, or a network problem.";
  }
  if (lower.includes("uri malformed") || lower.includes("invalid scheme") || lower.includes("mongodb_uri is missing")) {
    return message;
  }
  return `MongoDB connection failed (${code || error.name || "error"}). ${message}`;
}

async function connectDB() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  } catch (error) {
    const wrapped = new Error(classifyMongoError(error));
    wrapped.cause = error;
    throw wrapped;
  }

  console.log(`MongoDB connected (database: ${mongoose.connection.name})`);
}

module.exports = connectDB;
module.exports.classifyMongoError = classifyMongoError;
module.exports.sanitizeErrorMessage = sanitizeErrorMessage;
