// src/components/FaceDetection.jsx
import React, { useRef, useEffect } from 'react';

// Cache the module + model loading across mounts so we don't re-download
let faceapiModulePromise = null;
let modelsLoadedPromise = null;

const loadFaceApi = async () => {
  if (!faceapiModulePromise) {
    faceapiModulePromise = import('face-api.js');
  }
  const faceapi = await faceapiModulePromise;

  if (!modelsLoadedPromise) {
    const MODEL_URL = process.env.PUBLIC_URL + '/models';
    modelsLoadedPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);
  }
  await modelsLoadedPromise;
  return faceapi;
};

const FaceDetection = ({ onEmotionDetected, stopVideoRef }) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const intervalRef = useRef(null);
  const streamRef = useRef(null);
  const faceapiRef = useRef(null); // holds the loaded module

  // Start webcam after models load
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const faceapi = await loadFaceApi();
        if (cancelled) return;
        faceapiRef.current = faceapi;
        await startVideo();
      } catch (err) {
        console.error('Error loading face-api or starting video:', err);
      }
    })();

    // wire stop to parent
    if (stopVideoRef) stopVideoRef.current = stopVideo;

    return () => {
      cancelled = true;
      clearInterval(intervalRef.current);
      intervalRef.current = null;
      stopVideo();
    };
    // eslint-disable-next-line
  }, []);

  const startVideo = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        // when it starts playing, kick off detection loop
        videoRef.current.onplay = () => {
          if (!intervalRef.current) {
            intervalRef.current = setInterval(detectFace, 100);
          }
        };
      }
    } catch (err) {
      console.error('Error accessing webcam:', err);
    }
  };

  const stopVideo = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const detectFace = async () => {
    const faceapi = faceapiRef.current;
    const videoEl = videoRef.current;
    const canvas = canvasRef.current;
    if (!faceapi || !videoEl || videoEl.paused || videoEl.ended || !canvas) return;

    // Ensure canvas matches current video size
    const width = videoEl.videoWidth || 480;
    const height = videoEl.videoHeight || 270;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const detections = await faceapi
      .detectAllFaces(videoEl, new faceapi.TinyFaceDetectorOptions())
      .withFaceLandmarks()
      .withFaceExpressions();

    const displaySize = { width, height };
    faceapi.matchDimensions(canvas, displaySize);
    const resizedDetections = faceapi.resizeResults(detections, displaySize);

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    faceapi.draw.drawDetections(canvas, resizedDetections);
    faceapi.draw.drawFaceLandmarks(canvas, resizedDetections);
    faceapi.draw.drawFaceExpressions(canvas, resizedDetections);

    if (detections.length > 0 && onEmotionDetected) {
      const expressions = detections[0].expressions;
      const emotionTuples = Object.entries(expressions).map(([emotion, confidence]) => [
        emotion,
        confidence,
        Date.now(),
      ]);
      const sortedEmotionTuples = emotionTuples.sort((a, b) => b[1] - a[1]);
      onEmotionDetected(sortedEmotionTuples);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <video ref={videoRef} autoPlay muted playsInline width="480" height="270" style={{ position: 'relative' }} />
      <canvas ref={canvasRef} style={{ position: 'absolute', left: 0, top: 0 }} />
    </div>
  );
};

export default FaceDetection;