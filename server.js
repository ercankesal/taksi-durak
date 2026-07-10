// Taksi Durağı Canlı İzleme - Backend
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// CORS — Android WebView fetch için şart
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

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

// HTTP REST API (Android native uygulama için — WebSocket'a gerek kalmadan basit POST)
app.use(express.json());
app.post('/api/driver/register', (req, res) => {
  const { name, plate } = req.body || {};
  if (!name || !plate) return res.status(400).json({ error: 'name ve plate zorunlu' });
  const cleanName = String(name).slice(0, 40);
  const cleanPlate = String(plate).slice(0, 15).toUpperCase();

  // Aynı plakayla bağlı sürücü varsa kapat
  let prevLoc = null;
  for (const [oldId, d] of drivers.entries()) {
    if (d.plate === cleanPlate) {
      prevLoc = { lat: d.lat, lng: d.lng, speed: d.speed, heading: d.heading, status: d.status };
      drivers.delete(oldId);
      io.to('admins').emit('driver:removed', { id: oldId });
    }
  }

  const id = 'http-' + Date.now() + '-' + Math.random().toString(36).slice(2,8);
  drivers.set(id, {
    id, name: cleanName, plate: cleanPlate,
    lat: prevLoc?.lat ?? null, lng: prevLoc?.lng ?? null,
    speed: prevLoc?.speed ?? 0, heading: prevLoc?.heading ?? 0,
    status: prevLoc?.status ?? 'available',
    updatedAt: Date.now()
  });
  io.to('admins').emit('driver:added', drivers.get(id));
  console.log(`[http+] ${cleanName} / ${cleanPlate}`);
  res.json({ ok: true, id, reconnected: !!prevLoc });
});

app.post('/api/driver/:id/location', (req, res) => {
  const { id } = req.params;
  const { lat, lng, speed, heading, status } = req.body || {};
  const d = drivers.get(id);
  if (!d) return res.status(404).json({ error: 'Sürücü bulunamadı' });
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'lat, lng gerekli' });
  }
  d.lat = lat; d.lng = lng;
  d.speed = speed ?? 0;
  d.heading = heading ?? 0;
  if (status) d.status = status;
  d.updatedAt = Date.now();
  io.to('admins').emit('driver:updated', d);
  res.json({ ok: true });
});

app.post('/api/driver/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const d = drivers.get(id);
  if (!d) return res.status(404).json({ error: 'Sürücü bulunamadı' });
  d.status = status;
  d.updatedAt = Date.now();
  io.to('admins').emit('driver:updated', d);
  res.json({ ok: true });
});

app.delete('/api/driver/:id', (req, res) => {
  const { id } = req.params;
  if (drivers.has(id)) {
    drivers.delete(id);
    io.to('admins').emit('driver:removed', { id });
    res.json({ ok: true });
  } else {
    res.status(404).json({ error: 'Sürücü bulunamadı' });
  }
});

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
    const cleanName = String(name).slice(0, 40);
    const cleanPlate = String(plate).slice(0, 15).toUpperCase();

    // Aynı plakayla zaten bağlı bir sürücü varsa, eski bağlantının bilgilerini al ve kapat
    // (aynı kişi telefonunu kapatıp yeniden açtığında çakışma olmasın, konum bilgisi korunsun)
    let prevLoc = null;
    let reconnected = false;
    for (const [oldId, oldDriver] of drivers.entries()) {
      if (oldDriver.plate === cleanPlate && oldId !== socket.id) {
        prevLoc = { lat: oldDriver.lat, lng: oldDriver.lng, speed: oldDriver.speed, heading: oldDriver.heading, status: oldDriver.status };
        reconnected = true;
        console.log(`[driver-replace] ${cleanPlate} eski baglanti kapatiliyor, konum korunuyor`);
        drivers.delete(oldId);
        io.to('admins').emit('driver:removed', { id: oldId });
        const oldSock = io.sockets.sockets.get(oldId);
        if (oldSock) oldSock.emit('driver:kicked', { reason: 'Aynı plaka ile yeni bağlantı açıldı' });
      }
    }

    drivers.set(socket.id, {
      id: socket.id,
      name: cleanName,
      plate: cleanPlate,
      lat: prevLoc?.lat ?? null,
      lng: prevLoc?.lng ?? null,
      speed: prevLoc?.speed ?? 0,
      heading: prevLoc?.heading ?? 0,
      status: prevLoc?.status ?? 'available',
      updatedAt: Date.now()
    });
    io.to('admins').emit('driver:added', drivers.get(socket.id));
    socket.emit('driver:registered', { ok: true, reconnected: !!prevLoc });
    console.log(`[driver+] ${cleanName} / ${cleanPlate}${prevLoc ? ' (reconnect)' : ''}`);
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