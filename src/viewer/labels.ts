import { CanvasTexture, Sprite, SpriteMaterial } from 'three/webgpu';

const CANVAS_WIDTH = 512;
const CANVAS_HEIGHT = 128;

export class TextSprite {
  readonly sprite: Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly material: SpriteMaterial;
  private text = '';

  constructor(worldHeight: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context is unavailable.');
    this.context = context;

    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = 'srgb';
    this.material = new SpriteMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.sprite = new Sprite(this.material);
    this.sprite.renderOrder = 20;
    this.setWorldHeight(worldHeight);
  }

  setWorldHeight(height: number): void {
    const safe = Math.max(height, 1e-6);
    this.sprite.scale.set(safe * (CANVAS_WIDTH / CANVAS_HEIGHT), safe, 1);
  }

  setText(text: string): void {
    this.text = text;
    this.redraw();
  }

  private redraw(): void {
    const context = this.context;
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    let fontSize = 34;
    context.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    while (fontSize > 18 && context.measureText(this.text).width > CANVAS_WIDTH - 48) {
      fontSize -= 2;
      context.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    }

    const textWidth = Math.min(CANVAS_WIDTH - 32, context.measureText(this.text).width + 32);
    const boxWidth = Math.max(96, textWidth);
    const boxHeight = fontSize + 32;
    const x = (CANVAS_WIDTH - boxWidth) / 2;
    const y = (CANVAS_HEIGHT - boxHeight) / 2;
    const radius = 18;

    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + boxWidth - radius, y);
    context.quadraticCurveTo(x + boxWidth, y, x + boxWidth, y + radius);
    context.lineTo(x + boxWidth, y + boxHeight - radius);
    context.quadraticCurveTo(x + boxWidth, y + boxHeight, x + boxWidth - radius, y + boxHeight);
    context.lineTo(x + radius, y + boxHeight);
    context.quadraticCurveTo(x, y + boxHeight, x, y + boxHeight - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();

    context.fillStyle = 'rgba(255, 255, 255, 0.94)';
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = '#e8590c';
    context.stroke();

    context.fillStyle = '#0f172a';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(this.text, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 1);

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.sprite.removeFromParent();
    this.texture.dispose();
    this.material.dispose();
  }
}
