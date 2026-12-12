// Настройки app.json для сборки: имя, иконка вкладки браузера, веб как одностраничное приложение.
const fs = require('fs');
const file = process.argv[2];
const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
const e = (cfg.expo = cfg.expo || {});
e.name = 'MyDoc';
e.slug = 'mydoc-mobile';
e.scheme = 'mydoc';
e.ios = { ...(e.ios || {}), bundleIdentifier: 'kz.lirve.mydoc', supportsTablet: false };
e.android = { ...(e.android || {}), package: 'kz.lirve.mydoc' };
e.web = { ...(e.web || {}), bundler: 'metro', output: 'single', name: 'MyDoc', shortName: 'MyDoc',
          themeColor: '#2340D9', backgroundColor: '#F2F4F8', lang: 'ru' };
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
