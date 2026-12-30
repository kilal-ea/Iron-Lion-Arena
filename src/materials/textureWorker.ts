import {
  generateProceduralMapByKey,
  type ProceduralMapKey,
} from './texturePixelGenerators';

interface WorkerRequest {
  keys: ProceduralMapKey[];
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { keys } = event.data;
  for (const key of keys) {
    const result = generateProceduralMapByKey(key);
    const transfers: Transferable[] = [];
    if (result.pbr) {
      transfers.push(
        result.pbr.albedo.buffer,
        result.pbr.normal.buffer,
        result.pbr.orm.buffer,
      );
    }
    if (result.single) {
      transfers.push(result.single.buffer);
    }
    (self as unknown as Worker).postMessage(
      { type: 'map', key, ...result },
      transfers,
    );
  }
  (self as unknown as Worker).postMessage({ type: 'done' });
};
