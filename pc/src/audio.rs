//! Native Windows WASAPI anti-crackle audio engine using cpal.
//! Matches native hardware sample rate, uses zero-pop underrun decay and soft limiting.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::collections::VecDeque;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Arc, Mutex,
};

pub struct NativeAudio {
    _stream: Option<cpal::Stream>,
    buffer: Arc<Mutex<VecDeque<f32>>>,
    volume_bits: Arc<AtomicU32>,
    muted: Arc<AtomicBool>,
    pub sample_rate: f32,
}

impl NativeAudio {
    pub fn new(initial_vol: f32, initial_muted: bool) -> Self {
        let buffer = Arc::new(Mutex::new(VecDeque::<f32>::with_capacity(16384)));
        let volume_bits = Arc::new(AtomicU32::new(initial_vol.to_bits()));
        let muted = Arc::new(AtomicBool::new(initial_muted));

        let host = cpal::default_host();
        let Some(device) = host.default_output_device() else {
            return Self {
                _stream: None,
                buffer,
                volume_bits,
                muted,
                sample_rate: 44100.0,
            };
        };

        let Ok(default_cfg) = device.default_output_config() else {
            return Self {
                _stream: None,
                buffer,
                volume_bits,
                muted,
                sample_rate: 44100.0,
            };
        };

        let sample_rate = default_cfg.sample_rate().0 as f32;
        let channels = default_cfg.channels() as usize;
        let config: cpal::StreamConfig = default_cfg.into();

        let buf_cb = Arc::clone(&buffer);
        let vol_cb = Arc::clone(&volume_bits);
        let mute_cb = Arc::clone(&muted);
        let mut last_sample: f32 = 0.0;

        let stream = device
            .build_output_stream(
                &config,
                move |data: &mut [f32], _| {
                    let is_muted = mute_cb.load(Ordering::Relaxed);
                    let vol = if is_muted {
                        0.0
                    } else {
                        f32::from_bits(vol_cb.load(Ordering::Relaxed)) * 0.85
                    };

                    let mut q = match buf_cb.try_lock() {
                        Ok(guard) => guard,
                        Err(_) => {
                            for frame in data.chunks_mut(channels) {
                                last_sample *= 0.96;
                                for s in frame.iter_mut() {
                                    *s = last_sample * vol;
                                }
                            }
                            return;
                        }
                    };

                    for frame in data.chunks_mut(channels) {
                        let sample = if let Some(s) = q.pop_front() {
                            // Soft limiter to prevent clipping on laptop/handheld speakers
                            let limited = (s * 1.15).tanh();
                            last_sample = limited;
                            limited
                        } else {
                            // Zero-pop smooth exponential decay on underrun
                            last_sample *= 0.96;
                            last_sample
                        };
                        let out = sample * vol;
                        for ch in frame.iter_mut() {
                            *ch = out;
                        }
                    }
                },
                |_err| {},
                None,
            )
            .ok();

        if let Some(ref s) = stream {
            let _ = s.play();
        }

        Self {
            _stream: stream,
            buffer,
            volume_bits,
            muted,
            sample_rate,
        }
    }

    pub fn push_samples(&self, samples: &[f32]) {
        if samples.is_empty() {
            return;
        }
        if let Ok(mut q) = self.buffer.lock() {
            // Keep latency crisp (~120ms max cushion)
            if q.len() > 8000 {
                let drop_count = q.len() - 4000;
                q.drain(..drop_count);
            }
            q.extend(samples.iter().copied());
        }
    }

    pub fn buffered_len(&self) -> usize {
        self.buffer.lock().map(|q| q.len()).unwrap_or(0)
    }

    pub fn clear(&self) {
        if let Ok(mut q) = self.buffer.lock() {
            q.clear();
        }
    }

    pub fn set_volume(&self, vol: f32) {
        self.volume_bits.store(vol.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    pub fn set_muted(&self, m: bool) {
        self.muted.store(m, Ordering::Relaxed);
    }
}
