/**
 * WhatsApp to Slack Forwarding Service
 * Engine: whatsapp-web.js with Puppeteer
 * Webhook: Axios POST to Slack Incoming Webhook
 * Health Check: Express server on process.env.PORT || 3000
 * Session Storage: LocalAuth stored in ./wa-session
 */

const express = require('express');
const axios = require('axios');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth } = require('whatsapp-web.js');
const fs = require('fs');
const path = require('path');

// Ensure media directory exists
const MEDIA_DIR = path.join(__dirname, 'media');
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

// 1. Initialize Express Health Check & Media Server
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
// Serve media files publicly
app.use('/media', express.static(MEDIA_DIR));

// Root path health check endpoint
app.get('/', (req, res) => {
  res.status(200).send('200 OK - Active');
});

// Start listening for health check requests
const server = app.listen(PORT, () => {
  console.log(`[Express] Health check server listening on port ${PORT}`);
});

// 2. Configure WhatsApp Client with Puppeteer Options and LocalAuth
const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: './wa-session'
  }),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  }
});

// 3. WhatsApp Event Handlers

// QR Code generation handler for terminal authorization
client.on('qr', (qr) => {
  console.log('[WhatsApp] QR Code received, scan it with your phone:');
  qrcode.generate(qr, { small: true });
});

// Ready handler once client logs in and initializes
client.on('ready', () => {
  console.log('[WhatsApp] Client is ready and connected!');
});

// Display loading progress
client.on('loading_screen', (percent, message) => {
  console.log(`[WhatsApp] Loading: ${percent}% - ${message}`);
});

// Authenticated event logging
client.on('authenticated', () => {
  console.log('[WhatsApp] Authentication successful!');
});

// State changes
client.on('change_state', (state) => {
  console.log('[WhatsApp] State changed to:', state);
});

// Auth failure handler
client.on('auth_failure', (msg) => {
  console.error('[WhatsApp] Authentication failure:', msg);
});

// Disconnected handler
client.on('disconnected', (reason) => {
  console.warn('[WhatsApp] Client was logged out or disconnected:', reason);
  // Do not automatically call logout or crash on locked session files
});

/// App launch timestamp to filter out historical unread messages synced on startup
const APP_START_TIME = Math.floor(Date.now() / 1000) - 120;

/// Helper function to forward message to Slack
const forwardToSlack = async (msg) => {
  // Ignore old background/sync messages sent before app started (with 2 min buffer)
  if (msg.timestamp && msg.timestamp < APP_START_TIME) {
    return;
  }

  try {
    let senderName = 'Unknown Sender';
    let formattedPhone = 'N/A';
    let profilePicUrl = null;

    try {
      // 1. Get Chat & Contact safely
      let chat = null;
      let contact = null;

      try { chat = await msg.getChat(); } catch (e) { }
      try { contact = await msg.getContact(); } catch (e) { }

      // 2. Resolve Saved Contact Name or Fallback
      if (contact && contact.name) {
        senderName = contact.name;
      } else if (contact && contact.shortName) {
        senderName = contact.shortName;
      } else if (chat && chat.name) {
        senderName = chat.name;
      } else if (contact && contact.pushname) {
        senderName = contact.pushname;
      } else if (msg._data && msg._data.notifyName) {
        senderName = msg._data.notifyName;
      }

      // 3. Try to get profile picture URL
      if (contact) {
        try {
          profilePicUrl = await contact.getProfilePicUrl();
        } catch (e) { }
      }
    } catch (err) {
      console.warn('[WhatsApp] Error retrieving contact info:', err.message);
    }

    let messageText = msg.body || '';
    let publicMediaUrl = null;

    // Handle incoming images, videos, audio, voice notes, and documents
    if (msg.hasMedia) {
      console.log(`[WhatsApp] Media message type: "${msg.type}". Downloading attachment...`);
      let media = null;

      // Try fetching media via whatsapp-web.js helper or direct msg._data
      try {
        media = await msg.downloadMedia();
      } catch (e1) {
        try {
          // If msg.downloadMedia() failed, check if raw base64 data already exists in msg._data
          if (msg._data && msg._data.body && msg._data.mimetype) {
            media = {
              mimetype: msg._data.mimetype,
              data: msg._data.body,
              filename: msg._data.filename || null
            };
          }
        } catch (e2) { }
      }

      if (media && media.data) {
        try {
          const mime = media.mimetype || 'image/jpeg';
          let extension = 'jpg';
          if (mime.includes('/')) {
            extension = mime.split('/')[1].split(';')[0].replace('jpeg', 'jpg');
          }
          const filename = `media_${Date.now()}_${Math.random().toString(36).substring(7)}.${extension}`;
          const filePath = path.join(MEDIA_DIR, filename);

          const buffer = Buffer.from(media.data, 'base64');
          fs.writeFileSync(filePath, buffer);

          const mediaCategory = mime.split('/')[0];
          const fileCaption = msg.body ? ` - "${msg.body}"` : '';

          if (mediaCategory === 'image') {
            messageText = `📷 *[Photo Received]*${fileCaption}`;
            if (process.env.PUBLIC_URL) {
              publicMediaUrl = `${process.env.PUBLIC_URL}/media/${filename}`;
            }
          } else if (mediaCategory === 'video') {
            messageText = `🎥 *[Video Received]*${fileCaption}`;
          } else if (mediaCategory === 'audio') {
            messageText = `🎙️ *[Voice Note/Audio Received]*${fileCaption}`;
          } else {
            messageText = `📄 *[Document/File Received]* (${media.filename || filename})${fileCaption}`;
          }
        } catch (saveErr) {
          console.error('[WhatsApp] Error saving media file:', saveErr.message);
          messageText = messageText ? `📎 *[Attachment]* ${messageText}` : `📎 *[Media Attachment Received]*`;
        }
      } else {
        const typeLabel = msg.type ? msg.type.toUpperCase() : 'MEDIA';
        messageText = messageText ? `📎 *[${typeLabel}]* ${messageText}` : `📎 *[${typeLabel} Attachment Received]*`;
      }
    }

    if (!messageText) messageText = '[Empty Message]';

    const timestamp = msg.timestamp
      ? new Date(msg.timestamp * 1000).toLocaleString()
      : new Date().toLocaleString();

    console.log(`[WhatsApp] Forwarding message from "${senderName}": "${messageText}"`);

    const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;
    if (!slackWebhookUrl) {
      console.error('[Slack] Error: SLACK_WEBHOOK_URL environment variable is missing.');
      return;
    }

    const headerBlock = {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*New WhatsApp Message*\n*From:* *${senderName}*`
      }
    };

    if (profilePicUrl && typeof profilePicUrl === 'string' && profilePicUrl.startsWith('http')) {
      headerBlock.accessory = {
        type: 'image',
        image_url: profilePicUrl,
        alt_text: senderName
      };
    }

    const blocks = [
      headerBlock,
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `> ${messageText.replace(/\n/g, '\n> ')}`
        }
      }
    ];

    // If media file was saved and public server host exists, append Image Block
    if (publicMediaUrl) {
      blocks.push({
        type: 'image',
        image_url: publicMediaUrl,
        alt_text: 'WhatsApp Media Attachment'
      });
    }

    const slackPayload = {
      blocks: [
        ...blocks,
        {
          type: 'context',
          elements: [
            {
              type: 'mrkdwn',
              text: `📅 *Received:* ${timestamp}`
            }
          ]
        }
      ]
    };

    await axios.post(slackWebhookUrl, slackPayload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 10000
    });

    console.log('[Slack] Message successfully forwarded to Slack!');

  } catch (error) {
    console.error('[Slack Forwarding Error]:', error.message || error);
  }
};

// Deduplication map to prevent duplicate processing
const processedMessages = new Set();
const handleIncomingMsg = (msg) => {
  if (!msg || !msg.id || !msg.id.id) return;
  if (processedMessages.has(msg.id.id)) return;
  processedMessages.add(msg.id.id);

  if (processedMessages.size > 1000) {
    const firstItem = processedMessages.values().next().value;
    processedMessages.delete(firstItem);
  }

  forwardToSlack(msg);
};

// Listen to incoming and created messages
client.on('message', (msg) => handleIncomingMsg(msg));
client.on('message_create', (msg) => handleIncomingMsg(msg));

// 4. Start WhatsApp Client Connection
console.log('[WhatsApp] Initializing client...');
client.initialize();

// Graceful shutdown handling
process.on('SIGINT', async () => {
  console.log('[System] Shutting down gracefully...');
  server.close();
  await client.destroy();
  process.exit(0);
});
