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
  // Safari may not render a detached MediaStream video. Keep the muted source
  // off-screen (not display:none) and remove it during cleanup.
  source.setAttribute("aria-hidden", "true");
  source.style.cssText =
    "position:fixed;left:-10000px;top:0;width:1px;height:1px;pointer-events:none;opacity:0";
  document.body.append(source);
  let timer, output;
  const stop = () => {
    clearInterval(timer);
    output?.getTracks().forEach((t) => t.stop());
    source.pause();
    source.srcObject = null;
    source.remove();
  };
  try {
    await source.play();
    canvas.width = Math.min(source.videoWidth || 640, 640);
    canvas.height = Math.round(
      (canvas.width * (source.videoHeight || 480)) / (source.videoWidth || 640),
    );
    const ctx = canvas.getContext("2d", {
      alpha: false,
      willReadFrequently: true,
    });
    if (!ctx) throw new Error("Video effects are unavailable in this browser.");
    // Do not rely on CanvasRenderingContext2D.filter (not implemented in Safari).
    // Apply color transforms to pixels; soft portrait uses down/up-sampling.
    const soft = document.createElement("canvas");
    soft.width = Math.max(1, Math.round(canvas.width * 0.48));
    soft.height = Math.max(1, Math.round(canvas.height * 0.48));
    const blur = soft.getContext("2d", { alpha: false });
    function draw() {
      if (source.readyState < 2) return;
      if (effect === "portrait" && blur) {
        blur.drawImage(source, 0, 0, soft.width, soft.height);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(soft, 0, 0, canvas.width, canvas.height);
      } else ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height),
        d = frame.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i],
          g = d[i + 1],
          b = d[i + 2];
        if (effect === "mono") {
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          d[i] = d[i + 1] = d[i + 2] = l;
        } else if (effect === "warm") {
          d[i] = r * 1.08 + 8;
          d[i + 1] = g * 1.03 + 3;
          d[i + 2] = b * 0.91;
        } else {
          d[i] = (r - 128) * 0.94 + 136;
          d[i + 1] = (g - 128) * 0.94 + 136;
          d[i + 2] = (b - 128) * 0.94 + 136;
        }
      }
      ctx.putImageData(frame, 0, 0);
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
    output = canvas.captureStream(20);
    const track = output.getVideoTracks()[0];
    if (!track) throw new Error("This browser cannot send filtered video.");
    timer = setInterval(draw, 1000 / 20);
    return { track, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

// Combine microphone and user-authorized display audio into a single WebRTC
// audio track. Never connect the mix to local speakers (no feedback loop).
export function mixShareAudio(context, displayTrack, microphoneTrack) {
  const destination = context.createMediaStreamDestination();
  let micNode;
  const nodes = [];
  function connectInput(track) {
    if (!track || track.readyState !== "live") return null;
    const input = context.createMediaStreamSource(new MediaStream([track]));
    const gain = context.createGain();
    gain.gain.value = 0.72;
    input.connect(gain);
    gain.connect(destination);
    const node = { input, gain };
    nodes.push(node);
    return node;
  }
  connectInput(displayTrack);
  const setMic = (track) => {
    if (micNode) {
      micNode.input.disconnect();
      micNode.gain.disconnect();
    }
    micNode = connectInput(track);
  };
  setMic(microphoneTrack);
  return {
    track: destination.stream.getAudioTracks()[0],
    setMic,
    stop() {
      for (const node of nodes) {
        try {
          node.input.disconnect();
          node.gain.disconnect();
        } catch {}
      }
      destination.stream.getTracks().forEach((t) => t.stop());
      context.close().catch(() => {});
    },
  };
}
