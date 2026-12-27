import type { Trinket } from "./score";

type Ctx = CanvasRenderingContext2D;
const tau = 2 * Math.PI;
function circle(c: Ctx, x: number, y: number, r: number, color: string) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = color;
  c.fill();
}
function gleam(c: Ctx, x: number, y: number, r: number, ink: string) {
  c.beginPath();
  c.moveTo(x, y - r);
  for (let i = 1; i <= 4; i++)
    c.quadraticCurveTo(
      x,
      y,
      x + Math.sin(i * Math.PI * 0.5) * r,
      y - Math.cos(i * Math.PI * 0.5) * r,
    );
  c.closePath();
  c.fillStyle = ink;
  c.fill();
}
function haze(c: Ctx, tint: string) {
  const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  light.addColorStop(0, "#fffde7");
  light.addColorStop(0.29, `${tint}ba`);
  light.addColorStop(1, `${tint}00`);
  c.fillStyle = light;
  c.fillRect(-1, -1, 2, 2);
}

export function draw(c: Ctx, o: Trinket, x = o.x, y = o.y) {
  c.save();
  c.translate(x, y);
  c.scale(o.r, o.r);
  c.rotate(o.angle);
  c.globalAlpha *= o.opacity;
  c.lineJoin = "round";
  c.lineCap = "round";
  c.lineWidth = 0.078;
  const t = o.time;
  switch (o.type) {
    case "star":
      haze(c, "#ff9b59");
      gleam(c, 0, 0, 1.12, "#fc9b45");
      gleam(c, 0, 0, 0.94, "#ffed9e");
      gleam(c, 0, 0, 0.66, "#fffff8");
      break;
    case "glow":
      haze(c, "#83ffef");
      break;
    case "burst":
      for (let i = 0; i < 9; i++) {
        const theta = i * 2.39996 + Math.PI * t * 0.32;
        const r = i % 2 ? 0.96 : 0.64;
        const x = Math.cos(theta) * r,
          y = Math.sin(theta) * r;
        if (i % 3) gleam(c, x, y, 0.13 + 0.042 * (i % 4), i % 2 ? "#ffe890" : "#affaff");
        else circle(c, x, y, 0.066, "#ffffe9");
      }
      break;
    case "bubble": {
      const body = c.createRadialGradient(-0.12, -0.14, 0.04, 0, 0, 1);
      body.addColorStop(0, "#ddfcff12");
      body.addColorStop(0.63, "#71d3ff40");
      body.addColorStop(0.85, "#7fd4fc6e");
      body.addColorStop(1, "#ddd8ffc4");
      const edge = c.createLinearGradient(0.2, -1, -0.2, 1);
      edge.addColorStop(0, "#ffffeb");
      edge.addColorStop(0.26, "#7afafa");
      edge.addColorStop(0.61, "#f6f1ff");
      edge.addColorStop(0.82, "#ffaafb");
      edge.addColorStop(1, "#ade4ff");
      c.fillStyle = body;
      c.strokeStyle = edge;
      c.beginPath();
      c.arc(0, 0, 0.94, 0, tau);
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(0, 0, 0.73, 3.69, 4.5);
      c.lineWidth = 0.154;
      c.strokeStyle = "#ffffff";
      c.stroke();
      circle(c, -0.72, -0.16, 0.076, "#ffffff");
      c.beginPath();
      c.arc(0, 0, 0.8, 0.81, 1.65);
      c.lineWidth = 0.105;
      c.strokeStyle = "#ffe7fb";
      c.stroke();
      gleam(c, 0.61, -0.65, 0.14 + 0.11 * Math.abs(Math.cos(t * 3)), "#fffcdc");
      break;
    }
    case "ring":
      c.beginPath();
      c.ellipse(0, 0, 1, 0.28, 0, 0, tau);
      c.lineWidth = 0.047;
      c.strokeStyle = "#9cfdf1";
      c.stroke();
      gleam(c, Math.cos(t * 5.1), Math.sin(t * 5.1) * 0.28, 0.128, "#ffffff");
      break;
    case "cloud": {
      const cloud = c.createLinearGradient(0, -0.6, 0, 0.35);
      cloud.addColorStop(0, "#fffffb");
      cloud.addColorStop(0.76, "#e3fdff");
      cloud.addColorStop(1, "#9ddbff");
      c.beginPath();
      c.moveTo(-0.61, 0.34);
      c.bezierCurveTo(-1.18, 0.28, -1, -0.4, -0.58, -0.31);
      c.bezierCurveTo(-0.54, -0.83, 0.28, -0.82, 0.37, -0.33);
      c.bezierCurveTo(0.99, -0.5, 1.18, 0.3, 0.62, 0.35);
      c.quadraticCurveTo(0.06, 0.53, -0.61, 0.34);
      c.closePath();
      c.fillStyle = cloud;
      c.strokeStyle = "#81bfd8";
      c.fill();
      c.lineWidth = 0.047;
      c.stroke();
      c.beginPath();
      c.moveTo(0.36, -0.12);
      c.quadraticCurveTo(0.5, -0.32, 0.68, -0.17);
      c.strokeStyle = "#fff";
      c.stroke();
      break;
    }
    case "puff":
      circle(c, 0, 0, 1, "#fff7e7");
      break;
    case "sleep":
      for (let i = 0; i < 2; i++) {
        c.save();
        c.translate(0.41 - 0.76 * i, 0.52 - 0.84 * i - 0.086 * Math.sin(t * tau + i));
        c.scale(0.52 + 0.32 * i, 0.52 + 0.32 * i);
        c.beginPath();
        c.moveTo(-0.45, -0.47);
        c.lineTo(0.42, -0.47);
        c.lineTo(-0.42, 0.5);
        c.lineTo(0.44, 0.5);
        c.strokeStyle = "#396593";
        c.lineWidth = 0.38;
        c.stroke();
        c.strokeStyle = "#e2f8ff";
        c.lineWidth = 0.205;
        c.stroke();
        c.restore();
      }
      break;
    case "plane": {
      c.fillStyle = "#fffaf0";
      c.strokeStyle = "#6dbab5";
      c.lineWidth = 0.068;
      c.beginPath();
      c.moveTo(-0.95, -0.72);
      c.lineTo(1.2, -0.14);
      c.lineTo(-0.66, 0.81);
      c.lineTo(-0.46, 0.12);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = "#9de4df";
      c.beginPath();
      c.moveTo(-0.46, 0.12);
      c.lineTo(1.18, -0.14);
      c.lineTo(-0.11, 0.32);
      c.lineTo(-0.66, 0.81);
      c.closePath();
      c.fill();
      c.fillStyle = "#397997";
      c.beginPath();
      c.moveTo(-0.66, 0.81);
      c.lineTo(-0.46, 0.12);
      c.lineTo(-0.27, 0.34);
      c.fill();
      gleam(c, -0.21, -0.24, 0.24, "#f3a351");
      break;
    }
    case "heart":
      c.fillStyle = "#ff96ac";
      c.strokeStyle = "#fffaf0";
      c.lineWidth = 0.115;
      c.beginPath();
      c.moveTo(0, 0.84);
      c.bezierCurveTo(-1.91, -0.49, -0.56, -1.28, 0, -0.53);
      c.bezierCurveTo(0.56, -1.28, 1.91, -0.49, 0, 0.84);
      c.fill();
      c.stroke();
      break;
    case "onigiri": {
      c.fillStyle = "#fffdf0";
      c.strokeStyle = "#b08365";
      c.lineWidth = 0.083;
      c.beginPath();
      c.moveTo(-0.75, 0.71);
      c.bezierCurveTo(-1.22, 0.48, -0.49, -0.95, 0, -0.95);
      c.bezierCurveTo(0.49, -0.95, 1.22, 0.48, 0.75, 0.71);
      c.quadraticCurveTo(0, 0.91, -0.75, 0.71);
      c.fill();
      c.stroke();
      c.fillStyle = "#264757";
      c.fillRect(-0.336, 0.11, 0.672, 0.69);
      for (const x of [-0.24, 0.15, 0.26])
        circle(c, x, -0.31 + Math.abs(x - 0.13) * 0.53, 0.045, "#eeb880");
      break;
    }
    case "rice":
      c.strokeStyle = "#fff8dd";
      c.lineWidth = 0.071;
      for (let i = 0; i < 3; i++) {
        const u = (t * 0.67 + i / 3) % 1;
        c.globalAlpha = o.opacity * Math.sin(u * Math.PI);
        const x = -0.37 + 0.32 * i,
          y = -0.47 - u * 0.57;
        c.beginPath();
        c.moveTo(x, y);
        c.bezierCurveTo(x + 0.12, y - 0.14, x - 0.17, y - 0.14, x, y - 0.35);
        c.stroke();
      }
      c.globalAlpha = o.opacity;
      for (let i = 0; i < 9; i++)
        circle(c, (i - 4) * 0.147, -0.19 - 0.192 * Math.sin((i * Math.PI) / 8), 0.19, "#fffdeb");
      c.fillStyle = "#aadfff";
      c.strokeStyle = "#315e8f";
      c.lineWidth = 0.068;
      c.beginPath();
      c.moveTo(-0.88, -0.09);
      c.quadraticCurveTo(-0.83, 0.47, -0.27, 0.63);
      c.lineTo(-0.28, 0.76);
      c.lineTo(0.28, 0.76);
      c.lineTo(0.27, 0.63);
      c.quadraticCurveTo(0.81, 0.48, 0.87, -0.09);
      c.quadraticCurveTo(0, 0.07, -0.88, -0.09);
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(-0.72, 0.13);
      c.quadraticCurveTo(0.02, 0.29, 0.72, 0.13);
      c.stroke();
      gleam(c, 0, 0.42, 0.18, "#fff");
      break;
  }
  c.restore();
}
