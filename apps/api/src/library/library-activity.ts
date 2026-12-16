import { Injectable, MessageEvent } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';

export type LibraryActivityEvent = {
  type: 'ready' | 'library' | 'task';
  libraryId?: string;
  reason?: string;
};

@Injectable()
export class LibraryActivity {
  private readonly events = new Subject<LibraryActivityEvent>();

  publish(libraryId: string, reason: string) {
    this.events.next({ type: 'library', libraryId, reason });
  }

  publishTask() {
    this.events.next({ type: 'task' });
  }

  stream(): Observable<MessageEvent> {
    return new Observable((subscriber) => {
      subscriber.next({ data: { type: 'ready' } });
      const subscription = this.events.subscribe((event) => {
        subscriber.next({ data: event });
      });
      return () => subscription.unsubscribe();
    });
  }
}
