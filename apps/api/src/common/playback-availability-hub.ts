import { Injectable } from '@nestjs/common';

/** Hub global para invalidar caches de disponibilidade sem acoplar módulos. */
@Injectable()
export class PlaybackAvailabilityHub {
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  invalidate() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        /* listener isolado */
      }
    }
  }
}
