#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod rom_patch;

use audio::NativeAudio;
use eframe::egui::{self, Color32, ColorImage, Rounding, Pos2, Rect, RichText, Stroke, TextureHandle, TextureOptions, Vec2};
use gilrs::{Axis, Button, Gilrs};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::path::PathBuf;
use std::time::Instant;
use tetanes_core::common::ResetKind;
use tetanes_core::control_deck::ControlDeck;
use tetanes_core::input::{JoypadBtn, Player};

const NES_W: usize = 256;
const NES_H: usize = 240;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum AspectMode {
    Cine169,
    Ambilight,
    Classic43,
    Stretch169,
    Integer,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum PaletteMode {
    Vibrant,
    Classic,
    Ntsc,
    Cyber,
    Oled,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum ShaderMode {
    Pixel,
    Crt,
    CrtGlow,
    Smooth,
}

#[derive(Clone, Serialize, Deserialize)]
struct Cheats {
    inf_health: bool,
    inf_lives: bool,
    inf_coins: bool,
    invincible: bool,
    max_power: bool,
    slow_mo: bool,
    turbo: bool,
}

impl Default for Cheats {
    fn default() -> Self {
        Self {
            inf_health: false,
            inf_lives: false,
            inf_coins: false,
            invincible: false,
            max_power: false,
            slow_mo: false,
            turbo: false,
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct AppSettings {
    aspect: AspectMode,
    palette: PaletteMode,
    shader: ShaderMode,
    zoom: f32,
    scanlines: f32,
    brightness: f32,
    saturation: f32,
    volume: f32,
    muted: bool,
    rom_spanish: bool,
    modern_hud: bool,
    swap_ab: bool,
    last_rom_path: Option<PathBuf>,
    cheats: Cheats,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            aspect: AspectMode::Cine169,
            palette: PaletteMode::Vibrant,
            shader: ShaderMode::CrtGlow,
            zoom: 1.0,
            scanlines: 0.35,
            brightness: 1.05,
            saturation: 1.15,
            volume: 0.85,
            muted: false,
            rom_spanish: true,
            modern_hud: true,
            swap_ab: false,
            last_rom_path: None,
            cheats: Cheats::default(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum MenuTab {
    Game,
    Visual,
    Audio,
    Cheats,
    Controls,
}

struct ShatterhandApp {
    deck: ControlDeck,
    audio: NativeAudio,
    gilrs: Option<Gilrs>,
    settings: AppSettings,
    data_dir: PathBuf,

    raw_rom: Option<Vec<u8>>,
    rom_name: String,
    in_game: bool,
    menu_open: bool,
    active_tab: MenuTab,
    is_fullscreen: bool,
    gamepad_active: bool,
    combo_lock: bool,

    frame_tex: Option<TextureHandle>,
    robot_tex: Option<TextureHandle>,
    rgba_work: Vec<u8>,
    ambi_color: Color32,

    last_tick: Instant,
    frame_accum: f64,
    toast: Option<(String, Instant)>,
}

impl ShatterhandApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        setup_dark_glass_style(&cc.egui_ctx);

        let data_dir = std::env::var_os("APPDATA")
            .map(|p| PathBuf::from(p).join("ShatterhandRemasteredPC"))
            .unwrap_or_else(|| PathBuf::from("shatterhand_data"));
        let _ = std::fs::create_dir_all(&data_dir);

        let settings = load_settings(&data_dir);
        let audio = NativeAudio::new(settings.volume, settings.muted);
        let mut deck = ControlDeck::new();
        deck.set_sample_rate(audio.sample_rate);

        let gilrs = Gilrs::new().ok();

        let mut app = Self {
            deck,
            audio,
            gilrs,
            settings,
            data_dir,
            raw_rom: None,
            rom_name: String::new(),
            in_game: false,
            menu_open: false,
            active_tab: MenuTab::Visual,
            is_fullscreen: false,
            gamepad_active: false,
            combo_lock: false,
            frame_tex: None,
            robot_tex: None,
            rgba_work: vec![0u8; NES_W * NES_H * 4],
            ambi_color: Color32::from_rgb(0, 80, 120),
            last_tick: Instant::now(),
            frame_accum: 0.0,
            toast: None,
        };

        if let Some(path) = app.settings.last_rom_path.clone() {
            if path.exists() {
                app.load_rom_from_path(path, false);
            }
        }
        app
    }

    fn show_toast(&mut self, msg: impl Into<String>) {
        self.toast = Some((msg.into(), Instant::now()));
    }

    fn save_settings(&self) {
        let path = self.data_dir.join("settings.json");
        if let Ok(json) = serde_json::to_string_pretty(&self.settings) {
            let _ = std::fs::write(path, json);
        }
    }

    fn pick_rom_dialog(&mut self) {
        if let Some(path) = rfd::FileDialog::new()
            .set_title("Seleccionar ROM de NES (.nes)")
            .add_filter("NES ROM", &["nes"])
            .pick_file()
        {
            self.load_rom_from_path(path, true);
        }
    }

    fn load_rom_from_path(&mut self, path: PathBuf, notify: bool) {
        match std::fs::read(&path) {
            Ok(bytes) => {
                if bytes.len() < 16 || &bytes[0..4] != b"NES\x1a" {
                    self.show_toast("Archivo inválido: debe ser una ROM NES (.nes)");
                    return;
                }
                let name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("game.nes")
                    .to_string();
                self.raw_rom = Some(bytes);
                self.rom_name = name.clone();
                self.settings.last_rom_path = Some(path);
                self.save_settings();
                if notify {
                    self.show_toast(format!("ROM cargada: {name}"));
                }
            }
            Err(_) => {
                if notify {
                    self.show_toast("No se pudo leer el archivo ROM");
                }
            }
        }
    }

    fn start_game(&mut self, load_slot: Option<usize>) {
        let Some(ref raw) = self.raw_rom else {
            self.pick_rom_dialog();
            return;
        };
        let (patched, count) = rom_patch::apply_spanish_patch(raw, self.settings.rom_spanish);
        self.deck = ControlDeck::new();
        self.deck.set_sample_rate(self.audio.sample_rate);
        self.audio.clear();

        let mut cursor = Cursor::new(patched);
        if let Err(e) = self.deck.load_rom(&self.rom_name, &mut cursor) {
            self.show_toast(format!("Error al cargar ROM: {e}"));
            return;
        }
        self.in_game = true;
        self.menu_open = false;
        self.last_tick = Instant::now();
        self.frame_accum = 0.0;

        if let Some(slot) = load_slot {
            self.load_state_slot(slot);
        } else if count > 0 {
            self.show_toast("Parche Español aplicado · SELECT+START o ESC = Menú");
        } else {
            self.show_toast("SELECT+START o ESC para abrir el Menú en Caliente");
        }
    }

    fn slot_path(&self, slot: usize) -> PathBuf {
        self.data_dir.join(format!("slot_{slot}.state"))
    }

    fn save_state_slot(&mut self, slot: usize) {
        let mut buf = Vec::new();
        if self.deck.save_state(&mut buf).is_ok() {
            if std::fs::write(self.slot_path(slot), &buf).is_ok() {
                self.show_toast(format!("Partida guardada en Ranura {slot}"));
                return;
            }
        }
        self.show_toast("Error al guardar estado");
    }

    fn load_state_slot(&mut self, slot: usize) {
        if let Ok(bytes) = std::fs::read(self.slot_path(slot)) {
            if self.deck.load_state(bytes.as_slice()).is_ok() {
                self.audio.clear();
                self.menu_open = false;
                self.show_toast(format!("Ranura {slot} cargada"));
                return;
            }
        }
        self.show_toast("Ranura vacía o incompatible");
    }

    fn apply_hot_cheats(&mut self) {
        let ram = self.deck.wram_mut();
        let c = &self.settings.cheats;
        if c.inf_health {
            ram[0x05C5] = 0x08;
        }
        if c.inf_lives {
            ram[0x071C] = 0x09;
        }
        if c.inf_coins {
            ram[0x05C6] = 0x0F;
            ram[0x05C7] = 0x27;
        }
        if c.invincible {
            ram[0x05C2] = 0x7E;
        }
        if c.max_power {
            ram[0x05C8] = 0x03;
        }
    }

    fn poll_inputs(&mut self, ctx: &egui::Context) {
        // Keyboard fullscreen toggle (F11 or Alt+Enter)
        let toggle_fs = ctx.input(|i| {
            i.key_pressed(egui::Key::F11)
                || (i.modifiers.alt && i.key_pressed(egui::Key::Enter))
        });
        if toggle_fs {
            self.is_fullscreen = !self.is_fullscreen;
            ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(self.is_fullscreen));
        }

        // ESC toggles Hot Menu
        if self.in_game && ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
            self.menu_open = !self.menu_open;
            if self.menu_open {
                self.active_tab = MenuTab::Game;
                self.audio.clear();
            }
        }

        let mut up = false;
        let mut down = false;
        let mut left = false;
        let mut right = false;
        let mut a = false;
        let mut b = false;
        let mut select = false;
        let mut start = false;

        // Keyboard input
        ctx.input(|i| {
            up |= i.key_down(egui::Key::ArrowUp) || i.key_down(egui::Key::W);
            down |= i.key_down(egui::Key::ArrowDown) || i.key_down(egui::Key::S);
            left |= i.key_down(egui::Key::ArrowLeft) || i.key_down(egui::Key::A);
            right |= i.key_down(egui::Key::ArrowRight) || i.key_down(egui::Key::D);
            b |= i.key_down(egui::Key::Z) || i.key_down(egui::Key::K);
            a |= i.key_down(egui::Key::X) || i.key_down(egui::Key::J);
            select |= i.modifiers.shift || i.key_down(egui::Key::Tab);
            start |= i.key_down(egui::Key::Enter);
        });

        // Native Gamepad input (XInput / DirectInput via gilrs)
        if let Some(ref mut gilrs) = self.gilrs {
            while gilrs.next_event().is_some() {}
            let mut any_gp = false;
            for (_id, gp) in gilrs.gamepads() {
                if !gp.is_connected() {
                    continue;
                }
                any_gp = true;
                up |= gp.is_pressed(Button::DPadUp) || gp.value(Axis::LeftStickY) > 0.45;
                down |= gp.is_pressed(Button::DPadDown) || gp.value(Axis::LeftStickY) < -0.45;
                left |= gp.is_pressed(Button::DPadLeft) || gp.value(Axis::LeftStickX) < -0.45;
                right |= gp.is_pressed(Button::DPadRight) || gp.value(Axis::LeftStickX) > 0.45;
                let a_raw = gp.is_pressed(Button::South) || gp.is_pressed(Button::North);
                let b_raw = gp.is_pressed(Button::East) || gp.is_pressed(Button::West);
                if self.settings.swap_ab {
                    a |= b_raw;
                    b |= a_raw;
                } else {
                    a |= a_raw;
                    b |= b_raw;
                }
                select |= gp.is_pressed(Button::Select);
                start |= gp.is_pressed(Button::Start);
            }
            self.gamepad_active = any_gp;
        }

        // SELECT + START combo opens/closes Hot Menu
        if select && start {
            if !self.combo_lock && self.in_game {
                self.combo_lock = true;
                self.menu_open = !self.menu_open;
                if self.menu_open {
                    self.active_tab = MenuTab::Game;
                    self.audio.clear();
                }
            }
            select = false;
            start = false;
        } else if !select && !start {
            self.combo_lock = false;
        }

        if self.in_game && !self.menu_open {
            let jp = self.deck.joypad_mut(Player::One);
            jp.set_button(JoypadBtn::Up, up);
            jp.set_button(JoypadBtn::Down, down);
            jp.set_button(JoypadBtn::Left, left);
            jp.set_button(JoypadBtn::Right, right);
            jp.set_button(JoypadBtn::A, a);
            jp.set_button(JoypadBtn::B, b);
            jp.set_button(JoypadBtn::Select, select);
            jp.set_button(JoypadBtn::Start, start);
        }
    }

    fn step_emulation(&mut self, ctx: &egui::Context) {
        if !self.in_game || self.menu_open {
            self.last_tick = Instant::now();
            return;
        }

        let now = Instant::now();
        let dt = (now - self.last_tick).as_secs_f64().min(0.05);
        self.last_tick = now;

        let speed: f64 = if self.settings.cheats.slow_mo {
            0.5
        } else if self.settings.cheats.turbo {
            1.5
        } else {
            1.0
        };

        let frame_sec = 1.0 / (60.0988 * speed);
        self.frame_accum += dt;

        // Audio-locked pacing at 1.0x speed
        if (speed - 1.0).abs() < 0.01 {
            let buffered = self.audio.buffered_len();
            if buffered > 6000 {
                self.frame_accum = self.frame_accum.min(frame_sec * 0.5);
            } else if buffered < 1800 && self.frame_accum < frame_sec {
                self.frame_accum = frame_sec;
            }
        }

        let mut ran = false;
        let mut steps = 0;
        while self.frame_accum >= frame_sec && steps < 3 {
            self.apply_hot_cheats();
            let _ = self.deck.clock_frame();
            self.audio.push_samples(self.deck.audio_samples());
            self.deck.clear_audio_samples();
            self.frame_accum -= frame_sec;
            steps += 1;
            ran = true;
        }

        if ran {
            self.upload_textures(ctx);
        }
    }

    fn upload_textures(&mut self, ctx: &egui::Context) {
        let fb = self.deck.frame_buffer();
        let pal = self.settings.palette;
        let bright = self.settings.brightness;
        let sat = self.settings.saturation;

        let mut sum_r: u64 = 0;
        let mut sum_g: u64 = 0;
        let mut sum_b: u64 = 0;
        let mut samples: u64 = 0;

        for i in (0..fb.len()).step_by(4) {
            let mut r = fb[i] as f32;
            let mut g = fb[i + 1] as f32;
            let mut b = fb[i + 2] as f32;

            match pal {
                PaletteMode::Classic => {}
                PaletteMode::Vibrant => {
                    r = r * 1.07 + 4.0;
                    g = g * 1.04 + 2.0;
                    b = b * 1.11 + 5.0;
                }
                PaletteMode::Ntsc => {
                    let nr = r * 1.09 + g * 0.05;
                    let ng = g * 1.02 + r * 0.04;
                    let nb = b * 0.92 + 4.0;
                    r = nr;
                    g = ng;
                    b = nb;
                }
                PaletteMode::Cyber => {
                    let nr = r * 1.12 + b * 0.08;
                    let ng = g * 1.03 + b * 0.09;
                    let nb = b * 1.22 + 8.0;
                    r = nr;
                    g = ng;
                    b = nb;
                }
                PaletteMode::Oled => {
                    r = if r < 22.0 { 0.0 } else { (r - 10.0) * 1.14 };
                    g = if g < 22.0 { 0.0 } else { (g - 10.0) * 1.14 };
                    b = if b < 22.0 { 0.0 } else { (b - 10.0) * 1.14 };
                }
            }

            // Brightness & saturation
            let luma = 0.299 * r + 0.587 * g + 0.114 * b;
            r = (luma + (r - luma) * sat) * bright;
            g = (luma + (g - luma) * sat) * bright;
            b = (luma + (b - luma) * sat) * bright;

            let ru = r.clamp(0.0, 255.0) as u8;
            let gu = g.clamp(0.0, 255.0) as u8;
            let bu = b.clamp(0.0, 255.0) as u8;

            self.rgba_work[i] = ru;
            self.rgba_work[i + 1] = gu;
            self.rgba_work[i + 2] = bu;
            self.rgba_work[i + 3] = 255;

            if (i & 63) == 0 {
                sum_r += ru as u64;
                sum_g += gu as u64;
                sum_b += bu as u64;
                samples += 1;
            }
        }

        if samples > 0 {
            self.ambi_color = Color32::from_rgb(
                ((sum_r / samples) as f32 * 0.75).min(255.0) as u8,
                ((sum_g / samples) as f32 * 0.75).min(255.0) as u8,
                ((sum_b / samples) as f32 * 0.75).min(255.0) as u8,
            );
        }

        let tex_opts = if self.settings.shader == ShaderMode::Smooth {
            TextureOptions::LINEAR
        } else {
            TextureOptions::NEAREST
        };

        let img = ColorImage::from_rgba_unmultiplied([NES_W, NES_H], &self.rgba_work);
        match self.frame_tex {
            Some(ref mut handle) => handle.set(img, tex_opts),
            None => {
                self.frame_tex = Some(ctx.load_texture("nes_frame", img, tex_opts));
            }
        }

        // Crop 76x28 robot Alpha/Beta box region (x=94..170, y=14..42)
        const RW: usize = 76;
        const RH: usize = 28;
        let mut r_rgba = vec![0u8; RW * RH * 4];
        for y in 0..RH {
            let src_start = ((14 + y) * NES_W + 94) * 4;
            let dst_start = y * RW * 4;
            r_rgba[dst_start..dst_start + RW * 4]
                .copy_from_slice(&self.rgba_work[src_start..src_start + RW * 4]);
        }
        let r_img = ColorImage::from_rgba_unmultiplied([RW, RH], &r_rgba);
        match self.robot_tex {
            Some(ref mut handle) => handle.set(r_img, TextureOptions::NEAREST),
            None => {
                self.robot_tex = Some(ctx.load_texture("robot_boxes", r_img, TextureOptions::NEAREST));
            }
        }
    }

    fn draw_home_screen(&mut self, ctx: &egui::Context) {
        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(Color32::from_rgb(6, 9, 18)))
            .show(ctx, |ui| {
                let rect = ui.max_rect();
                let painter = ui.painter();
                // Ambient cyber glow orbs
                painter.circle_filled(
                    Pos2::new(rect.left() + 180.0, rect.top() + 140.0),
                    240.0,
                    Color32::from_rgba_unmultiplied(0, 229, 255, 22),
                );
                painter.circle_filled(
                    Pos2::new(rect.right() - 180.0, rect.bottom() - 120.0),
                    260.0,
                    Color32::from_rgba_unmultiplied(255, 46, 99, 22),
                );

                ui.add_space(22.0);
                ui.horizontal(|ui| {
                    ui.add_space(28.0);
                    pill_badge(ui, "● SHATTERHAND · PC NATIVO RUST", Color32::from_rgb(0, 229, 255));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.add_space(28.0);
                        pill_badge(ui, "60 FPS · WASAPI", Color32::from_rgb(255, 107, 145));
                        pill_badge(ui, "BYOR", Color32::from_rgb(255, 183, 3));
                        pill_badge(ui, "ESPAÑOL", Color32::from_rgb(0, 229, 255));
                    });
                });

                ui.add_space(28.0);
                ui.horizontal(|ui| {
                    ui.add_space(28.0);
                    // Left Hero Glass Card
                    let avail_w = ui.available_width() - 28.0;
                    let left_w = (avail_w * 0.56).max(380.0);
                    let right_w = (avail_w - left_w - 20.0).max(260.0);

                    glass_frame().show(ui, |ui| {
                        ui.set_width(left_w);
                        ui.set_min_height(360.0);
                        ui.label(
                            RichText::new("EDICIÓN REMASTERIZADA · NATIVO WINDOWS")
                                .size(11.5)
                                .strong()
                                .color(Color32::from_rgb(255, 183, 3)),
                        );
                        ui.add_space(6.0);
                        ui.label(
                            RichText::new("SHATTERHAND")
                                .size(44.0)
                                .strong()
                                .color(Color32::from_rgb(225, 248, 255)),
                        );
                        ui.add_space(10.0);
                        ui.label(
                            RichText::new(
                                "Año 2030. El agente especial Steve Hermann, equipado con brazos cibernéticos, debe detener a Metal Command.\n\nMotor 100% nativo en Rust (tetanes-core) con audio WASAPI sin petardeos, Modern UI GPU, parche al español en memoria, HUD Moderno y trucos en caliente.",
                            )
                            .size(14.0)
                            .color(Color32::from_rgb(168, 182, 210)),
                        );
                        ui.add_space(22.0);

                        let has_rom = self.raw_rom.is_some();
                        ui.horizontal(|ui| {
                            let main_lbl = if has_rom {
                                "▶  Iniciar Misión"
                            } else {
                                "📂  Cargar ROM (.nes)"
                            };
                            let btn = egui::Button::new(
                                RichText::new(main_lbl)
                                    .size(16.0)
                                    .strong()
                                    .color(Color32::from_rgb(4, 16, 25)),
                            )
                            .fill(Color32::from_rgb(0, 229, 255))
                            .rounding(Rounding::same(12.0))
                            .min_size(Vec2::new(190.0, 44.0));
                            if ui.add(btn).clicked() {
                                self.start_game(None);
                            }

                            if has_rom {
                                let chg = egui::Button::new(RichText::new("📂 Cambiar ROM").size(14.0))
                                    .rounding(Rounding::same(12.0))
                                    .min_size(Vec2::new(140.0, 44.0));
                                if ui.add(chg).clicked() {
                                    self.pick_rom_dialog();
                                }
                                if self.slot_path(1).exists() {
                                    let cont = egui::Button::new(RichText::new("↺ Continuar").size(14.0))
                                        .rounding(Rounding::same(12.0))
                                        .min_size(Vec2::new(120.0, 44.0));
                                    if ui.add(cont).clicked() {
                                        self.start_game(Some(1));
                                    }
                                }
                            }
                        });

                        ui.add_space(18.0);
                        ui.separator();
                        ui.add_space(8.0);
                        let status = if has_rom {
                            format!("ROM lista: {} · Pulsa SELECT+START o ESC para el Menú en Caliente · F11 Pantalla Completa", self.rom_name)
                        } else {
                            "Sin ROM cargada · Selecciona tu propia copia legal .nes para empezar".to_string()
                        };
                        ui.label(RichText::new(status).size(12.0).color(Color32::from_rgb(154, 167, 194)));
                    });

                    ui.add_space(20.0);

                    // Right Feature Cards (Configurable en frío)
                    ui.vertical(|ui| {
                        ui.set_width(right_w);
                        if feature_card(ui, "✦  Mejoras Visuales", "16:9 Cine, Ambilight, Shaders CRT, Paletas y Zoom") {
                            self.active_tab = MenuTab::Visual;
                            self.menu_open = true;
                        }
                        ui.add_space(10.0);
                        let vol_str = if self.settings.muted {
                            "Silenciado".to_string()
                        } else {
                            format!("WASAPI Nativo · {}%", (self.settings.volume * 100.0) as i32)
                        };
                        if feature_card(ui, "♫  Audio Nativo NES", &vol_str) {
                            self.active_tab = MenuTab::Audio;
                            self.menu_open = true;
                        }
                        ui.add_space(10.0);
                        let active_cheats = self.count_active_cheats();
                        let cheat_str = if active_cheats == 0 {
                            "Ningún truco activo".to_string()
                        } else {
                            format!("{active_cheats} truco(s) activo(s)")
                        };
                        if feature_card(ui, "⚡  Trucos en Caliente", &cheat_str) {
                            self.active_tab = MenuTab::Cheats;
                            self.menu_open = true;
                        }
                        ui.add_space(10.0);
                        let lang_str = if self.settings.rom_spanish {
                            "Español (Parche en memoria)"
                        } else {
                            "Original (ROM sin parche)"
                        };
                        if feature_card(ui, "文  Idioma de la ROM", lang_str) {
                            self.settings.rom_spanish = !self.settings.rom_spanish;
                            self.save_settings();
                            self.show_toast(if self.settings.rom_spanish {
                                "Parche Español activado"
                            } else {
                                "ROM Original activada"
                            });
                        }
                    });
                });
            });
    }

    fn draw_game_screen(&mut self, ctx: &egui::Context) {
        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(Color32::from_rgb(2, 4, 9)))
            .show(ctx, |ui| {
                let avail = ui.max_rect();
                let painter = ui.painter();

                // 16:9 Ambilight reactive glow backdrop
                if self.settings.aspect == AspectMode::Ambilight {
                    let c = self.ambi_color;
                    painter.rect_filled(
                        avail,
                        0.0,
                        Color32::from_rgba_unmultiplied(c.r(), c.g(), c.b(), 145),
                    );
                }

                // Compute game rect based on aspect mode + live Zoom
                let base_rect = match self.settings.aspect {
                    AspectMode::Cine169 => avail,
                    AspectMode::Stretch169 => avail,
                    AspectMode::Ambilight | AspectMode::Classic43 => {
                        let aspect = NES_W as f32 / NES_H as f32;
                        let h = avail.height() * 0.96;
                        let w = (h * aspect).min(avail.width() * 0.96);
                        let h = w / aspect;
                        Rect::from_center_size(avail.center(), Vec2::new(w, h))
                    }
                    AspectMode::Integer => {
                        let scale = ((avail.height() / NES_H as f32).floor().max(1.0))
                            .min((avail.width() / NES_W as f32).floor().max(1.0));
                        Rect::from_center_size(
                            avail.center(),
                            Vec2::new(NES_W as f32 * scale, NES_H as f32 * scale),
                        )
                    }
                };

                let zoom = self.settings.zoom;
                let target_size = if self.settings.aspect == AspectMode::Cine169 {
                    let cover_scale = (avail.width() / NES_W as f32).max(avail.height() / NES_H as f32);
                    Vec2::new(
                        NES_W as f32 * cover_scale * 1.06 * zoom,
                        NES_H as f32 * cover_scale * zoom,
                    )
                } else {
                    base_rect.size() * zoom
                };
                let draw_rect = Rect::from_center_size(base_rect.center(), target_size);

                if let Some(ref tex) = self.frame_tex {
                    painter.image(
                        tex.id(),
                        draw_rect,
                        Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0)),
                        Color32::WHITE,
                    );
                }

                // CRT Scanlines overlay
                if matches!(self.settings.shader, ShaderMode::Crt | ShaderMode::CrtGlow)
                    && self.settings.scanlines > 0.01
                {
                    let alpha = (self.settings.scanlines * 130.0).clamp(0.0, 180.0) as u8;
                    let stroke = Stroke::new(1.5, Color32::from_rgba_unmultiplied(0, 0, 0, alpha));
                    let mut y = draw_rect.top().max(avail.top());
                    let max_y = draw_rect.bottom().min(avail.bottom());
                    while y < max_y {
                        painter.line_segment(
                            [
                                Pos2::new(draw_rect.left().max(avail.left()), y),
                                Pos2::new(draw_rect.right().min(avail.right()), y),
                            ],
                            stroke,
                        );
                        y += 4.0;
                    }
                }

                // Top-left status pills + Top-right Menu button
                egui::Area::new(egui::Id::new("top_hud_left"))
                    .fixed_pos(Pos2::new(12.0, 10.0))
                    .show(ctx, |ui| {
                        ui.horizontal(|ui| {
                            pill_badge(
                                ui,
                                if self.settings.muted { "🔇 MUDO" } else { "♫ WASAPI" },
                                Color32::from_rgb(0, 229, 255),
                            );
                            if self.gamepad_active {
                                pill_badge(ui, "🎮 MANDO", Color32::from_rgb(0, 230, 118));
                            }
                            let ac = self.count_active_cheats();
                            if ac > 0 {
                                pill_badge(ui, &format!("⚡ {ac} TRUCOS"), Color32::from_rgb(255, 107, 145));
                            }
                        });
                    });

                egui::Area::new(egui::Id::new("top_hud_right"))
                    .anchor(egui::Align2::RIGHT_TOP, Vec2::new(-12.0, 10.0))
                    .show(ctx, |ui| {
                        let btn = egui::Button::new(
                            RichText::new("☰ MENÚ (ESC)").size(12.0).strong().color(Color32::WHITE),
                        )
                        .fill(Color32::from_rgba_unmultiplied(14, 22, 40, 200))
                        .stroke(Stroke::new(1.0, Color32::from_rgba_unmultiplied(0, 229, 255, 120)))
                        .rounding(Rounding::same(12.0));
                        if ui.add(btn).clicked() {
                            self.menu_open = true;
                            self.active_tab = MenuTab::Game;
                            self.audio.clear();
                        }
                    });

                // Modern Glassmorphism Live HUD (Top-Center) + Robot α/β Mirror (Top-Left)
                if self.settings.modern_hud {
                    let ram = self.deck.wram();
                    let hp = ram[0x05C5];
                    let lives = ram[0x071C];
                    if hp > 0 || lives > 0 {
                        let max_hp: u8 = if hp > 8 { 16 } else { 8 };
                        let pct = (hp as f32 / max_hp as f32).clamp(0.0, 1.0);
                        let raw_coins = ((ram[0x05C7] as u32) << 8) | (ram[0x05C6] as u32);
                        let gold = (raw_coins * 10).min(99990);
                        let pwr = ram[0x05C8];
                        let robot_on = ram[0x05C2] > 0;

                        egui::Area::new(egui::Id::new("modern_hud_bar"))
                            .anchor(egui::Align2::CENTER_TOP, Vec2::new(0.0, 8.0))
                            .show(ctx, |ui| {
                                egui::Frame::none()
                                    .fill(Color32::from_rgba_unmultiplied(8, 13, 25, 195))
                                    .stroke(Stroke::new(1.0, Color32::from_rgba_unmultiplied(0, 229, 255, 110)))
                                    .rounding(Rounding::same(12.0))
                                    .inner_margin(egui::Margin::symmetric(14.0, 6.0))
                                    .show(ui, |ui| {
                                        ui.horizontal(|ui| {
                                            ui.label(RichText::new("VIDA").size(10.0).strong().color(Color32::from_rgb(154, 167, 194)));
                                            let (bar_rect, _) = ui.allocate_exact_size(Vec2::new(72.0, 9.0), egui::Sense::hover());
                                            ui.painter().rect_filled(bar_rect, 4.0, Color32::from_rgba_unmultiplied(255, 255, 255, 36));
                                            let bar_col = if pct <= 0.25 {
                                                Color32::from_rgb(255, 46, 99)
                                            } else if pct <= 0.5 {
                                                Color32::from_rgb(255, 183, 3)
                                            } else {
                                                Color32::from_rgb(0, 230, 118)
                                            };
                                            let fill_rect = Rect::from_min_size(
                                                bar_rect.min,
                                                Vec2::new(bar_rect.width() * pct, bar_rect.height()),
                                            );
                                            ui.painter().rect_filled(fill_rect, 4.0, bar_col);
                                            ui.label(RichText::new(format!("{hp}/{max_hp}")).size(12.5).strong().color(Color32::WHITE));

                                            ui.separator();
                                            ui.label(RichText::new("VIDAS").size(10.0).strong().color(Color32::from_rgb(154, 167, 194)));
                                            ui.label(RichText::new(format!("×{lives}")).size(12.5).strong().color(Color32::WHITE));

                                            ui.separator();
                                            ui.label(RichText::new("ORO").size(10.0).strong().color(Color32::from_rgb(154, 167, 194)));
                                            ui.label(RichText::new(format!("{gold:05}")).size(12.5).strong().color(Color32::from_rgb(255, 215, 90)));

                                            ui.separator();
                                            ui.label(RichText::new("PUÑOS").size(10.0).strong().color(Color32::from_rgb(154, 167, 194)));
                                            let pwr_str = if pwr >= 3 { "MAX★".to_string() } else { format!("NV.{}", pwr + 1) };
                                            ui.label(RichText::new(pwr_str).size(12.5).strong().color(Color32::WHITE));

                                            if robot_on {
                                                ui.separator();
                                                pill_badge(ui, "⚡ ROBOT", Color32::from_rgb(255, 183, 3));
                                            }
                                        });
                                    });
                            });

                        // Upper-Left Robot α/β Box Mirror
                        if let Some(ref rtex) = self.robot_tex {
                            egui::Area::new(egui::Id::new("robot_hud_corner"))
                                .fixed_pos(Pos2::new(12.0, 44.0))
                                .show(ctx, |ui| {
                                    egui::Frame::none()
                                        .fill(Color32::from_rgba_unmultiplied(8, 13, 25, 200))
                                        .stroke(Stroke::new(1.0, Color32::from_rgba_unmultiplied(0, 229, 255, 115)))
                                        .rounding(Rounding::same(12.0))
                                        .inner_margin(egui::Margin::symmetric(14.0, 6.0))
                                        .show(ui, |ui| {
                                            ui.vertical_centered(|ui| {
                                                ui.label(RichText::new("ROBOT α/β").size(9.5).strong().color(Color32::from_rgb(154, 167, 194)));
                                                ui.image((rtex.id(), Vec2::new(114.0, 42.0)));
                                            });
                                        });
                                });
                        }
                    }
                }
            });
    }

    fn draw_overlay_menu(&mut self, ctx: &egui::Context) {
        if !self.menu_open {
            return;
        }
        let title = if self.in_game {
            "MENÚ EN CALIENTE · SELECT+START / ESC"
        } else {
            "CONFIGURACIÓN EN FRÍO"
        };

        egui::Window::new(title)
            .collapsible(false)
            .resizable(false)
            .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
            .fixed_size(Vec2::new(660.0, 460.0))
            .frame(glass_frame().fill(Color32::from_rgba_unmultiplied(11, 16, 30, 242)))
            .show(ctx, |ui| {
                // Tab bar
                ui.horizontal(|ui| {
                    if self.in_game {
                        tab_button(ui, &mut self.active_tab, MenuTab::Game, "🎮 Partida");
                    }
                    tab_button(ui, &mut self.active_tab, MenuTab::Visual, "✦ Visuales");
                    tab_button(ui, &mut self.active_tab, MenuTab::Audio, "♫ Audio");
                    tab_button(ui, &mut self.active_tab, MenuTab::Cheats, "⚡ Trucos");
                    tab_button(ui, &mut self.active_tab, MenuTab::Controls, "🕹 Controles");
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.button("✕ Cerrar").clicked() {
                            self.menu_open = false;
                        }
                    });
                });
                ui.separator();
                ui.add_space(8.0);

                egui::ScrollArea::vertical().show(ui, |ui| match self.active_tab {
                    MenuTab::Game => {
                        ui.horizontal(|ui| {
                            if ui.add_sized([180.0, 40.0], egui::Button::new("▶ Reanudar")).clicked() {
                                self.menu_open = false;
                            }
                            if ui.add_sized([150.0, 40.0], egui::Button::new("↻ Reiniciar")).clicked() {
                                self.deck.reset(ResetKind::Hard);
                                self.audio.clear();
                                self.menu_open = false;
                                self.show_toast("Partida reiniciada");
                            }
                            if ui.add_sized([170.0, 40.0], egui::Button::new("⌂ Menú Principal")).clicked() {
                                self.in_game = false;
                                self.menu_open = false;
                                self.audio.clear();
                            }
                        });
                        ui.add_space(16.0);
                        ui.label(RichText::new("GUARDADO RÁPIDO (SAVE STATES)").size(11.5).strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.add_space(6.0);
                        for slot in 1..=3 {
                            let exists = self.slot_path(slot).exists();
                            ui.horizontal(|ui| {
                                ui.label(RichText::new(format!("Ranura {slot}")).strong());
                                ui.label(if exists { "(Con datos)" } else { "(Vacía)" });
                                if ui.button("💾 Guardar").clicked() {
                                    self.save_state_slot(slot);
                                }
                                if ui.add_enabled(exists, egui::Button::new("📂 Cargar")).clicked() {
                                    self.load_state_slot(slot);
                                }
                            });
                            ui.add_space(4.0);
                        }
                    }
                    MenuTab::Visual => {
                        let mut changed = false;
                        ui.label(RichText::new("RELACIÓN DE ASPECTO Y WIDESCREEN").size(11.5).strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.horizontal_wrapped(|ui| {
                            changed |= choice_btn(ui, &mut self.settings.aspect, AspectMode::Cine169, "16:9 Cine Fullscreen");
                            changed |= choice_btn(ui, &mut self.settings.aspect, AspectMode::Ambilight, "16:9 Ambilight");
                            changed |= choice_btn(ui, &mut self.settings.aspect, AspectMode::Classic43, "4:3 Clásico");
                            changed |= choice_btn(ui, &mut self.settings.aspect, AspectMode::Stretch169, "16:9 Estirado");
                            changed |= choice_btn(ui, &mut self.settings.aspect, AspectMode::Integer, "Escala Entera");
                        });

                        ui.add_space(10.0);
                        ui.label(RichText::new("SHADER DE PANTALLA").size(11.5).strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.horizontal_wrapped(|ui| {
                            changed |= choice_btn(ui, &mut self.settings.shader, ShaderMode::Pixel, "Píxel Nítido");
                            changed |= choice_btn(ui, &mut self.settings.shader, ShaderMode::Crt, "CRT Clásico");
                            changed |= choice_btn(ui, &mut self.settings.shader, ShaderMode::CrtGlow, "CRT Fósforo HD");
                            changed |= choice_btn(ui, &mut self.settings.shader, ShaderMode::Smooth, "HD Suavizado");
                        });

                        ui.add_space(10.0);
                        ui.label(RichText::new("PALETA REMASTERIZADA").size(11.5).strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.horizontal_wrapped(|ui| {
                            changed |= choice_btn(ui, &mut self.settings.palette, PaletteMode::Vibrant, "Vibrante HD");
                            changed |= choice_btn(ui, &mut self.settings.palette, PaletteMode::Classic, "NES Original");
                            changed |= choice_btn(ui, &mut self.settings.palette, PaletteMode::Ntsc, "NTSC Cálido");
                            changed |= choice_btn(ui, &mut self.settings.palette, PaletteMode::Cyber, "Cyber Neón");
                            changed |= choice_btn(ui, &mut self.settings.palette, PaletteMode::Oled, "OLED Profundo");
                        });

                        ui.add_space(12.0);
                        changed |= ui.add(egui::Slider::new(&mut self.settings.zoom, 0.85..=1.25).text("Zoom de Pantalla")).changed();
                        changed |= ui.add(egui::Slider::new(&mut self.settings.scanlines, 0.0..=1.0).text("Intensidad Scanlines")).changed();
                        changed |= ui.add(egui::Slider::new(&mut self.settings.brightness, 0.75..=1.35).text("Brillo")).changed();
                        changed |= ui.add(egui::Slider::new(&mut self.settings.saturation, 0.70..=1.60).text("Saturación")).changed();
                        changed |= ui.checkbox(&mut self.settings.modern_hud, "HUD Moderno en Pantalla (Vida / Vidas / Oro / Robot α-β)").changed();

                        if changed {
                            self.save_settings();
                        }
                    }
                    MenuTab::Audio => {
                        let mut changed = false;
                        ui.label(RichText::new(format!("Motor de Audio Nativo WASAPI ({:.0} Hz)", self.audio.sample_rate)).strong());
                        ui.add_space(8.0);
                        changed |= ui.add(egui::Slider::new(&mut self.settings.volume, 0.0..=1.0).text("Volumen NES")).changed();
                        changed |= ui.checkbox(&mut self.settings.muted, "Silenciar Todo").changed();
                        if changed {
                            self.audio.set_volume(self.settings.volume);
                            self.audio.set_muted(self.settings.muted);
                            self.save_settings();
                        }
                    }
                    MenuTab::Cheats => {
                        let mut changed = false;
                        ui.label("Los trucos se aplican en caliente directamente sobre la RAM del juego:");
                        ui.add_space(8.0);
                        changed |= ui.checkbox(&mut self.settings.cheats.inf_health, "Energía Infinita (05C5:08)").changed();
                        changed |= ui.checkbox(&mut self.settings.cheats.inf_lives, "Vidas Infinitas (071C:09)").changed();
                        changed |= ui.checkbox(&mut self.settings.cheats.inf_coins, "Monedas Infinitas (99990 Oro)").changed();
                        changed |= ui.checkbox(&mut self.settings.cheats.invincible, "Traje Robot Invencible (05C2:7E)").changed();
                        changed |= ui.checkbox(&mut self.settings.cheats.max_power, "Puños Máximo Poder (05C8:03)").changed();
                        if ui.checkbox(&mut self.settings.cheats.slow_mo, "Cámara Lenta Táctica (50%)").changed() {
                            if self.settings.cheats.slow_mo { self.settings.cheats.turbo = false; }
                            changed = true;
                        }
                        if ui.checkbox(&mut self.settings.cheats.turbo, "Modo Turbo (150%)").changed() {
                            if self.settings.cheats.turbo { self.settings.cheats.slow_mo = false; }
                            changed = true;
                        }
                        if changed {
                            self.save_settings();
                        }
                    }
                    MenuTab::Controls => {
                        ui.label(RichText::new("TECLADO").strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.label("• Mover: Flechas o WASD\n• Puño (B): Z o K   |   Salto (A): X o J\n• Select: Shift / Tab   |   Start: Enter\n• Menú en Caliente: ESC   |   Pantalla Completa: F11 o Alt+Enter");
                        ui.add_space(10.0);
                        ui.label(RichText::new("MANDO (XBOX / PLAYSTATION / 8BITDO)").strong().color(Color32::from_rgb(0, 229, 255)));
                        ui.label("Detección automática XInput/DirectInput. Pulsa SELECT + START para abrir el Menú en Caliente.");
                        ui.add_space(8.0);
                        if ui.checkbox(&mut self.settings.swap_ab, "Invertir botones A / B (Nintendo ↔ Xbox)").changed() {
                            self.save_settings();
                        }
                    }
                });
            });
    }

    fn count_active_cheats(&self) -> usize {
        let c = &self.settings.cheats;
        [c.inf_health, c.inf_lives, c.inf_coins, c.invincible, c.max_power, c.slow_mo, c.turbo]
            .into_iter()
            .filter(|&x| x)
            .count()
    }
}

impl eframe::App for ShatterhandApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.poll_inputs(ctx);
        self.step_emulation(ctx);

        if self.in_game {
            self.draw_game_screen(ctx);
        } else {
            self.draw_home_screen(ctx);
        }

        self.draw_overlay_menu(ctx);

        // Toast notification
        if let Some((ref msg, ts)) = self.toast {
            if ts.elapsed().as_secs_f32() < 2.6 {
                egui::Area::new(egui::Id::new("toast_overlay"))
                    .anchor(egui::Align2::CENTER_BOTTOM, Vec2::new(0.0, -22.0))
                    .show(ctx, |ui| {
                        egui::Frame::none()
                            .fill(Color32::from_rgba_unmultiplied(10, 16, 30, 235))
                            .stroke(Stroke::new(1.0, Color32::from_rgb(0, 229, 255)))
                            .rounding(Rounding::same(12.0))
                            .inner_margin(egui::Margin::symmetric(14.0, 6.0))
                            .show(ui, |ui| {
                                ui.label(RichText::new(msg).size(13.0).strong().color(Color32::WHITE));
                            });
                    });
            } else {
                self.toast = None;
            }
        }

        ctx.request_repaint();
    }
}

fn setup_dark_glass_style(ctx: &egui::Context) {
    let mut visuals = egui::Visuals::dark();
    visuals.window_fill = Color32::from_rgba_unmultiplied(12, 17, 30, 235);
    visuals.panel_fill = Color32::from_rgb(6, 9, 18);
    visuals.widgets.inactive.bg_fill = Color32::from_rgba_unmultiplied(255, 255, 255, 16);
    visuals.widgets.hovered.bg_fill = Color32::from_rgba_unmultiplied(0, 229, 255, 42);
    visuals.widgets.active.bg_fill = Color32::from_rgba_unmultiplied(0, 229, 255, 70);
    visuals.selection.bg_fill = Color32::from_rgba_unmultiplied(0, 229, 255, 90);
    ctx.set_visuals(visuals);
}

fn glass_frame() -> egui::Frame {
    egui::Frame::none()
        .fill(Color32::from_rgba_unmultiplied(16, 22, 38, 200))
        .stroke(Stroke::new(1.0, Color32::from_rgba_unmultiplied(255, 255, 255, 36)))
        .rounding(Rounding::same(12.0))
        .inner_margin(egui::Margin::same(20.0))
}

fn pill_badge(ui: &mut egui::Ui, text: &str, color: Color32) {
    egui::Frame::none()
        .fill(Color32::from_rgba_unmultiplied(color.r(), color.g(), color.b(), 32))
        .stroke(Stroke::new(1.0, Color32::from_rgba_unmultiplied(color.r(), color.g(), color.b(), 110)))
        .rounding(Rounding::same(12.0))
        .inner_margin(egui::Margin::symmetric(14.0, 6.0))
        .show(ui, |ui| {
            ui.label(RichText::new(text).size(11.0).strong().color(color));
        });
}

fn feature_card(ui: &mut egui::Ui, title: &str, subtitle: &str) -> bool {
    let resp = glass_frame()
        .inner_margin(egui::Margin::symmetric(14.0, 6.0))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(RichText::new(title).size(15.0).strong().color(Color32::WHITE));
            ui.label(RichText::new(subtitle).size(12.0).color(Color32::from_rgb(154, 167, 194)));
        })
        .response
        .interact(egui::Sense::click());
    resp.clicked()
}

fn tab_button(ui: &mut egui::Ui, current: &mut MenuTab, target: MenuTab, label: &str) {
    let active = *current == target;
    let btn = egui::Button::new(RichText::new(label).size(13.0).strong().color(if active {
        Color32::WHITE
    } else {
        Color32::from_rgb(154, 167, 194)
    }))
    .fill(if active {
        Color32::from_rgba_unmultiplied(0, 229, 255, 50)
    } else {
        Color32::TRANSPARENT
    })
    .stroke(Stroke::new(
        1.0,
        if active {
            Color32::from_rgb(0, 229, 255)
        } else {
            Color32::TRANSPARENT
        },
    ))
    .rounding(Rounding::same(12.0));
    if ui.add(btn).clicked() {
        *current = target;
    }
}

fn choice_btn<T: PartialEq + Copy>(ui: &mut egui::Ui, current: &mut T, val: T, label: &str) -> bool {
    let active = *current == val;
    let btn = egui::Button::new(RichText::new(label).size(12.5).strong())
        .fill(if active {
            Color32::from_rgba_unmultiplied(0, 229, 255, 55)
        } else {
            Color32::from_rgba_unmultiplied(255, 255, 255, 14)
        })
        .stroke(Stroke::new(
            1.0,
            if active {
                Color32::from_rgb(0, 229, 255)
            } else {
                Color32::from_rgba_unmultiplied(255, 255, 255, 28)
            },
        ))
        .rounding(Rounding::same(12.0));
    if ui.add(btn).clicked() {
        *current = val;
        true
    } else {
        false
    }
}

fn load_settings(dir: &PathBuf) -> AppSettings {
    let path = dir.join("settings.json");
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Shatterhand — Edición Remasterizada PC (BYOR)")
            .with_inner_size([1120.0, 650.0])
            .with_min_inner_size([720.0, 440.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Shatterhand Remastered PC",
        options,
        Box::new(|cc| Ok(Box::new(ShatterhandApp::new(cc)))),
    )
}
