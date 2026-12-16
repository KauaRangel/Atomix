import type {
  AvailabilityInspectInput,
  ByteAvailabilityReport,
} from './media-arrival.js';

/**
 * Provedor de disponibilidade de dados. O FilesystemProvider é obrigatório;
 * integrações de cliente torrent futuras implementam a mesma interface.
 */
export interface AvailabilityProvider {
  readonly id: string;
  supports(absolutePath: string, sourceRelativePath: string): boolean;
  inspect(input: AvailabilityInspectInput): Promise<ByteAvailabilityReport> | ByteAvailabilityReport;
}
