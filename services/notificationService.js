// Notification center: the one place that creates notifications and sends alert emails.
// Controllers call notify(...) after an action is saved. It never throws, so a notification
// or email problem can never break the action itself.
const Notification = require("../models/Notification");
const User = require("../models/User");
const email = require("./emailService");
const { buildNotification, readPreferences, wantsEmail } = require("./notificationRules");

const pendingEmails = new Set();

function idOf(value) {
  if (!value) return "";
  return String(value._id || value);
}

async function sendEmailFor(notification) {
  try {
    const user = await User.findById(notification.recipient).select("email notificationPrefs");
    if (!user || !wantsEmail(readPreferences(user), notification.category)) return;
    const sent = await email.sendNotificationEmail({
      to: user.email,
      title: notification.title,
      message: notification.message,
      link: notification.link
    });
    if (sent) {
      await Notification.updateOne({ _id: notification._id }, { $set: { emailedAt: new Date() } });
    }
  } catch (error) {
    console.error("Notification email failed:", error.message);
  }
}

// notify({ recipient, actor, type, data, refId }) -> the saved notification, or null.
async function notify({ recipient, actor = null, type, data = {}, refId = null }) {
  try {
    const recipientId = idOf(recipient);
    if (!recipientId) return null;
    // Nobody is notified about their own action.
    if (actor && idOf(actor) === recipientId) return null;
    const built = buildNotification(type, data);
    if (!built) {
      console.error(`Unknown notification type: ${type}`);
      return null;
    }
    const notification = await Notification.create({
      recipient: recipientId,
      actor: actor ? idOf(actor) : null,
      type,
      refId: refId ? idOf(refId) : null,
      ...built
    });
    if (email.isConfigured()) {
      // Sent in the background so a slow mail server never delays the page.
      const job = sendEmailFor(notification).finally(() => pendingEmails.delete(job));
      pendingEmails.add(job);
    }
    return notification;
  } catch (error) {
    console.error("Notification failed:", error.message);
    return null;
  }
}

async function notifyMany(list) {
  return Promise.all(list.map((item) => notify(item)));
}

// Tests wait for background emails with this.
async function flushEmails() {
  while (pendingEmails.size) {
    await Promise.all([...pendingEmails]);
  }
}

module.exports = { notify, notifyMany, flushEmails };
