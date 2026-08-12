# WhatsApp-to-Slack Forwarding Service

A production-ready WhatsApp message to Slack forwarding service built with `whatsapp-web.js`, Puppeteer, Axios, and Express.

---

## 📁 Deliverables Included

1. [`package.json`](file:///c:/Office/whatsappautomation/package.json) - Node.js dependencies configuration.
2. [`index.js`](file:///c:/Office/whatsappautomation/index.js) - Complete application code with Express health check server and WhatsApp listener.
3. [`Dockerfile`](file:///c:/Office/whatsappautomation/Dockerfile) - Docker container setup with required Linux headless Chromium dependencies.
4. [`.gitignore`](file:///c:/Office/whatsappautomation/.gitignore) - Excludes session data (`wa-session/`) and `node_modules`.

---

## 🚀 Terminal Commands & Running Options

### 1. Install Dependencies
```bash
npm install
```

---

### 2. Run Locally

Set your `SLACK_WEBHOOK_URL` environment variable and start the process:

#### On Linux / macOS:
```bash
export SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
export PORT=3000
npm start
```

#### On Windows (PowerShell):
```powershell
$env:SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
$env:PORT=3000
npm start
```

#### On Windows (CMD):
```cmd
set SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
set PORT=3000
npm start
```

---

### 3. Process Management with PM2 (Keep-Alive)

To keep the process running continuously in production across restarts and crashes:

#### Install PM2 Globally:
```bash
npm install -g pm2
```

#### Start Service with PM2:
```bash
SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK/URL" PORT=3000 pm2 start index.js --name "wa-slack-forwarder"
```

#### Useful PM2 Commands:
```bash
# View terminal logs (to scan QR code)
pm2 logs wa-slack-forwarder

# Check status
pm2 status

# Restart process
pm2 restart wa-slack-forwarder

# Save PM2 process list to start automatically on system reboot
pm2 save
pm2 startup
```

---

### 4. Running with Docker

#### Build Docker Image:
```bash
docker build -t whatsapp-slack-forwarder .
```

#### Run Docker Container:
```bash
docker run -d \
  --name wa-slack-forwarder \
  -p 3000:3000 \
  -e SLACK_WEBHOOK_URL="https://hooks.slack.com/services/YOUR/WEBHOOK/URL" \
  -v $(pwd)/wa-session:/usr/src/app/wa-session \
  whatsapp-slack-forwarder
```

#### View Docker logs (to scan QR code):
```bash
docker logs -f wa-slack-forwarder
```
