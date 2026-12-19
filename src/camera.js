// Camera: getUserMedia with front/rear switch. Video never leaves the device.

let currentStream = null;

/** Start the camera on a <video>. facing: "user" (front) or "environment" (rear). */
export async function startCamera(video, facing = 'user') {
  if (!window.isSecureContext) throw Object.assign(new Error('insecure'), { name: 'InsecureContext' });
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' });

  stopCamera();
  currentStream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: facing },
      // 640x480 is plenty for hand landmarks and keeps budget phones fast.
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30 },
    },
  });
  video.srcObject = currentStream;
  await video.play();
  const track = currentStream.getVideoTracks()[0];
  return { label: track?.label || 'camera', facing };
}

export function stopCamera() {
  currentStream?.getTracks().forEach((t) => t.stop());
  currentStream = null;
}

/** True if the device has more than one camera (so the switch button is useful). */
export async function hasMultipleCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length > 1;
  } catch {
    return false;
  }
}

/** A friendly, plain-language message for each way the camera can fail. */
export function cameraErrorMessage(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Tap the lock icon in the address bar, allow the camera, then tap Start camera again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
      return 'The camera is busy in another app. Close that app and try again.';
    case 'InsecureContext':
      return 'The camera needs a secure (https://) page. Open the https:// address instead.';
    case 'NotSupportedError':
      return 'This browser cannot use the camera. Try Chrome.';
    default:
      return `The camera could not start (${err?.name || 'unknown error'}).`;
  }
}
