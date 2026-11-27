import * as zlib from 'zlib';
import * as protobuf from 'protobufjs';

// SVGA 2.x 文件 = zlib(deflate) 压缩的 protobuf(MovieEntity)
// 结构来自 https://github.com/svga/SVGA-Format/blob/master/proto/svga.proto
const SVGA_PROTO = `
syntax = "proto3";
package com.opensource.svga;
message MovieParams { float viewBoxWidth = 1; float viewBoxHeight = 2; int32 fps = 3; int32 frames = 4; }
message SpriteEntity { string imageKey = 1; repeated FrameEntity frames = 2; string matteKey = 3; }
message AudioEntity { string audioKey = 1; int32 startFrame = 2; int32 endFrame = 3; int32 startTime = 4; int32 totalTime = 5; }
message Layout { float x = 1; float y = 2; float width = 3; float height = 4; }
message Transform { float a = 1; float b = 2; float c = 3; float d = 4; float tx = 5; float ty = 6; }
message ShapeEntity {
  enum ShapeType { SHAPE = 0; RECT = 1; ELLIPSE = 2; KEEP = 3; }
  message ShapeArgs { string d = 1; }
  message RectArgs { float x = 1; float y = 2; float width = 3; float height = 4; float cornerRadius = 5; }
  message EllipseArgs { float x = 1; float y = 2; float radiusX = 3; float radiusY = 4; }
  message ShapeStyle {
    message RGBAColor { float r = 1; float g = 2; float b = 3; float a = 4; }
    enum LineCap { LineCap_BUTT = 0; LineCap_ROUND = 1; LineCap_SQUARE = 2; }
    enum LineJoin { LineJoin_MITER = 0; LineJoin_ROUND = 1; LineJoin_BEVEL = 2; }
    RGBAColor fill = 1; RGBAColor stroke = 2; float strokeWidth = 3;
    LineCap lineCap = 4; LineJoin lineJoin = 5; float miterLimit = 6;
    float lineDashI = 7; float lineDashII = 8; float lineDashIII = 9;
  }
  ShapeType type = 1;
  oneof args { ShapeArgs shape = 2; RectArgs rect = 3; EllipseArgs ellipse = 4; }
  ShapeStyle styles = 10;
  Transform transform = 11;
}
message FrameEntity { float alpha = 1; Layout layout = 2; Transform transform = 3; string clipPath = 4; repeated ShapeEntity shapes = 5; }
message MovieEntity { string version = 1; MovieParams params = 2; map<string, bytes> images = 3; repeated SpriteEntity sprites = 4; repeated AudioEntity audios = 5; }
`;

export interface Transform { a: number; b: number; c: number; d: number; tx: number; ty: number }
export interface RGBA { r: number; g: number; b: number; a: number }
export interface Shape {
    type: 'SHAPE' | 'RECT' | 'ELLIPSE' | 'KEEP';
    shape?: { d: string };
    rect?: { x: number; y: number; width: number; height: number; cornerRadius: number };
    ellipse?: { x: number; y: number; radiusX: number; radiusY: number };
    styles?: {
        fill?: RGBA; stroke?: RGBA; strokeWidth: number;
        lineCap: string; lineJoin: string; miterLimit: number;
        lineDashI: number; lineDashII: number; lineDashIII: number;
    };
    transform?: Transform;
}
export interface Frame {
    alpha: number;
    layout?: { x: number; y: number; width: number; height: number };
    transform?: Transform;
    clipPath: string;
    shapes: Shape[];
}
export interface Sprite { imageKey: string; matteKey: string; frames: Frame[] }
export interface Movie {
    version: string;
    params: { viewBoxWidth: number; viewBoxHeight: number; fps: number; frames: number };
    images: Record<string, Uint8Array>;
    sprites: Sprite[];
}

let movieType: protobuf.Type | undefined;

export function decodeSvga(data: Uint8Array): Movie {
    if (data[0] === 0x50 && data[1] === 0x4b) {
        throw new Error('SVGA 1.x (zip) format is not supported');
    }
    const raw = zlib.inflateSync(data);
    movieType ??= protobuf.parse(SVGA_PROTO).root.lookupType('com.opensource.svga.MovieEntity');
    const movie = movieType.toObject(movieType.decode(raw), {
        defaults: true, enums: String, longs: Number, oneofs: false,
    }) as Movie;
    if (!movie.params || movie.params.viewBoxWidth <= 0 || movie.params.viewBoxHeight <= 0) {
        throw new Error('invalid SVGA: missing viewBox');
    }
    return movie;
}
