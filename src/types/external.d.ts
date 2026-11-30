declare module 'ffprobe-static' {
  const ffprobeStatic: { path: string };
  export default ffprobeStatic;
}

declare module 'node-webpmux' {
  namespace WebP {
    interface SaveOptions {
      width?: number;
      height?: number;
      bgColor?: [number, number, number, number];
      loops?: number;
      delay?: number;
      exif?: boolean;
      iccp?: boolean;
      xmp?: boolean;
    }

    class Image {
      width: number;
      height: number;
      hasAnim: boolean;
      hasAlpha: boolean;
      exif: Buffer | undefined;
      load(data: Buffer | string): Promise<void>;
      save(path: null, options?: SaveOptions): Promise<Buffer>;
      save(path: string, options?: SaveOptions): Promise<void>;
    }
  }

  export default WebP;
}
