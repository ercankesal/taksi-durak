// Taksi Durağı Canlı İzleme - Backend
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// Statik dosyaları servis et
app.use(express.static(path.join(__dirname, 'public')));

// Sayfa yönlendirmeleri
app.get('/', (req, res) => res.redirect('/map'));
app.get('/map', (req, res) => res.sendFile(path.join(__dirname, 'public', 'map.html')));
app.get('/driver', (req, res) => res.sendFile(path.join(__dirname, 'public', 'driver.html')));

// API: Durak bilgisi
app.get('/api/station', (req, res) => {
  res.json({
    name: 'Güngören Taksi Durağı',
    address: 'Barış Sk. No:2, Güngören / İstanbul',
    lat: 41.016165,
    lng: 28.889083,
    radiusKm: 5 // sürücülerin durağa "bağlı" sayılma mesafesi
  });
});

// In-memory sürücü deposu
// driverId -> { id, name, plate, stationId, lat, lng, speed, heading, status, updatedAt }
const drivers = new Map();

io.on('connection', (socket) => {
  console.log('[+] Bağlantı:', socket.id);

  // Yönetici haritaya abone olur
  socket.on('admin:subscribe', () => {
    socket.join('admins');
    // mevcut sürücü listesini gönder
    socket.emit('drivers:snapshot', Array.from(drivers.values()));
  });

  // Sürücü kaydı
  socket.on('driver:register', (data) => {
    const { name, plate } = data;
    if (!name || !plate) {
      socket.emit('error:msg', 'İsim ve plaka zorunlu');
      return;
    }
    drivers.set(socket.id, {
      id: socket.id,
      name: String(name).slice(0, 40),
      plate: String(plate).slice(0, 15).toUpperCase(),
      lat: null,
      lng: null,
      speed: 0,
      heading: 0,
      status: 'offline', // offline | available | busy
      updatedAt: Date.now()
    });
    io.to('admins').emit('driver:added', drivers.get(socket.id));
    socket.emit('driver:registered', { ok: true });
    console.log(`[driver+] ${name} / ${plate}`);
  });

  // GPS güncellemesi
  socket.on('driver:location', (data) => {
    const d = drivers.get(socket.id);
    if (!d) return;
    d.lat = data.lat;
    d.lng = data.lng;
    d.speed = data.speed ?? 0;
    d.heading = data.heading ?? 0;
    d.status = data.status ?? d.status;
    d.updatedAt = Date.now();
    // Tüm admin'lere yayınla
    io.to('admins').emit('driver:updated', d);
  });

  // Durum değişimi (müsait / mesgul)
  socket.on('driver:status', (status) => {
    const d = drivers.get(socket.id);
    if (!d) return;
    d.status = status;
    d.updatedAt = Date.now();
    io.to('admins').emit('driver:updated', d);
  });

  socket.on('disconnect', () => {
    const d = drivers.get(socket.id);
    if (d) {
      console.log(`[driver-] ${d.name}`);
      drivers.delete(socket.id);
      io.to('admins').emit('driver:removed', { id: socket.id });
    } else {
      console.log('[-] Bağlantı koptu:', socket.id);
    }
  });
});

// 30 saniyedir güncellenmeyen sürücüleri offline say
setInterval(() => {
  const now = Date.now();
  for (const d of drivers.values()) {
    if (d.status !== 'offline' && now - d.updatedAt > 30000) {
      d.status = 'offline';
      io.to('admins').emit('driver:updated', d);
    }
  }
}, 10000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚕 Taksi durağı sunucusu: http://localhost:${PORT}`);
  console.log(`   Yönetici haritası:  http://localhost:${PORT}/map`);
  console.log(`   Sürücü paneli:      http://localhost:${PORT}/driver`);
});