// Sürücü simülasyonu - gerçek zamanlı GPS akışını test eder
const { io } = require('socket.io-client');

const drivers = [
  { name: 'Ahmet Yılmaz', plate: '34 ABC 123', lat: 41.016165, lng: 28.889083, speed: 30 },
  { name: 'Mehmet Demir', plate: '34 DEF 456', lat: 41.022, lng: 28.895, speed: 0 },
  { name: 'Ayşe Kaya', plate: '34 GHI 789', lat: 41.010, lng: 28.880, speed: 45 }
];

const sockets = [];

drivers.forEach((d, i) => {
  const s = io('http://localhost:3000');
  s.on('connect', () => {
    console.log(`✓ ${d.name} bağlandı`);
    s.emit('driver:register', { name: d.name, plate: d.plate });
    setTimeout(() => {
      let step = 0;
      setInterval(() => {
        step++;
        // basit rastgele hareket
        const newLat = d.lat + (Math.random() - 0.5) * 0.002;
        const newLng = d.lng + (Math.random() - 0.5) * 0.002;
        d.lat = newLat; d.lng = newLng;
        const status = Math.random() > 0.7 ? 'busy' : 'available';
        s.emit('driver:location', {
          lat: newLat, lng: newLng,
          speed: d.speed + Math.random() * 10,
          heading: Math.random() * 360,
          status
        });
        if (step % 3 === 0) console.log(`  ${d.name} → (${newLat.toFixed(4)}, ${newLng.toFixed(4)}) ${status}`);
      }, 2000);
    }, 500);
  });
  sockets.push(s);
});

setTimeout(() => {
  console.log('\nSimülasyon 12 saniye sonra duracak...');
  setTimeout(() => {
    sockets.forEach(s => s.close());
    process.exit(0);
  }, 12000);
}, 1000);