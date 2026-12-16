import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { IptvIdentifyService } from '../dist/iptv/iptv-identify.service.js';
import { IptvService } from '../dist/iptv/iptv.service.js';

const rounds = Number(process.argv[2] ?? '5');
const retryMisses = process.argv.includes('--retry-misses');

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const identify = app.get(IptvIdentifyService);
    const iptv = app.get(IptvService);
    console.log('stats_before', JSON.stringify(await iptv.identificationStats()));
    for (let i = 0; i < rounds; i += 1) {
      const result = await identify.enrichPending(40, {
        retryMisses: retryMisses && i === 0,
      });
      console.log(`round_${i + 1}`, JSON.stringify(result));
      if (result.skipped || (result.updated === 0 && result.missed === 0 && result.reclassified === 0)) {
        break;
      }
    }
    console.log('stats_after', JSON.stringify(await iptv.identificationStats()));
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
