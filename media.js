// Browser-local video processing only. No frames or audio are recorded or uploaded.
export const videoEffects = [
  ["none", "Natural"],
  ["warm", "Warm light"],
  ["mono", "Black & white"],
  ["portrait", "Soft portrait"],
];
export async function effectTrack(raw, effect) {
  if (effect === "none") return { track: raw, stop() {} };
  const canvas = document.createElement("canvas");
  if (!canvas.captureStream)
    throw new Error("Video effects are not available in this browser.");
  const source = document.createElement("video");
  source.muted = true;
  source.playsInline = true;
  source.srcObject = new MediaStream([raw]);
  let timer, output;
  const stop = () => {
    clearInterval(timer);
    output?.getTracks().forEach((t) => t.stop());
    source.pause();
    source.srcObject = null;
  };
  try {
    await source.play();
    canvas.width = Math.min(source.videoWidth || 640, 1280);
    canvas.height = Math.round(
      (canvas.width * (source.videoHeight || 480)) / (source.videoWidth || 640),
    );
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx || !("filter" in ctx))
      throw new Error("Video effects are not available in this browser.");
    function draw() {
      if (source.readyState < 2) return;
      ctx.filter =
        effect === "warm"
          ? "sepia(0.2) saturate(1.15) brightness(1.06)"
          : effect === "mono"
            ? "grayscale(1)"
            : "blur(0.8px) contrast(0.94) brightness(1.08)";
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";
      if (effect === "portrait") {
        const g = ctx.createRadialGradient(
          canvas.width / 2,
          canvas.height / 2,
          canvas.height * 0.25,
          canvas.width / 2,
          canvas.height / 2,
          canvas.width * 0.65,
        );
        g.addColorStop(0, "transparent");
        g.addColorStop(1, "rgba(16,24,35,0.22)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
    draw();
    output = canvas.captureStream(24);
    timer = setInterval(draw, 1000 / 24);
    return { track: output.getVideoTracks()[0], stop };
  } catch (error) {
    stop();
    throw error;
  }
}
