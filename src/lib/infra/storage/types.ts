export interface ArtifactObject {
  url: string;
  pathname: string;
}

export interface ArtifactPutOptions {
  contentType: string;
  publicAccess?: boolean;
}

export interface ArtifactStorageProvider {
  readonly name: string;
  isConfigured(): boolean;
  put(
    pathname: string,
    body: Buffer | string,
    opts: ArtifactPutOptions
  ): Promise<ArtifactObject>;
  list(prefix: string): Promise<ArtifactObject[]>;
  deleteMany(urls: string[]): Promise<void>;
}
