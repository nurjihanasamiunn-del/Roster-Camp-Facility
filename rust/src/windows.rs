use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum App {
    Files,
    Editor,
    Calculator,
}

impl App {
    const ALL: [Self; 3] = [Self::Files, Self::Editor, Self::Calculator];

    fn index(self) -> usize {
        match self {
            Self::Files => 0,
            Self::Editor => 1,
            Self::Calculator => 2,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Window {
    Closed,
    Visible,
    Minimized,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WindowAction {
    Open { app: App },
    Focus { app: App },
    Task { app: App },
    Minimize { app: App },
    Maximize { app: App },
    Close { app: App },
    Tile,
}

pub struct Desktop {
    windows: [Window; 3],
    focus_order: Vec<App>,
    maximized: Option<App>,
}

#[derive(Serialize)]
pub struct DesktopView {
    windows: Vec<(App, Window)>,
    focused: Option<App>,
    maximized: Option<App>,
}

impl Default for Desktop {
    fn default() -> Self {
        Self {
            windows: [Window::Visible, Window::Visible, Window::Closed],
            focus_order: vec![App::Editor, App::Files],
            maximized: None,
        }
    }
}

impl Desktop {
    fn focused(&self) -> Option<App> {
        self.focus_order
            .iter()
            .rev()
            .copied()
            .find(|app| self.windows[app.index()] == Window::Visible)
    }

    fn focus(&mut self, app: App) {
        if self.maximized.is_some_and(|maximized| maximized != app) {
            self.maximized = None;
        }
        self.focus_order.retain(|other| *other != app);
        self.focus_order.push(app);
    }

    fn open(&mut self, app: App) {
        self.windows[app.index()] = Window::Visible;
        self.focus(app);
    }

    fn hide(&mut self, app: App, state: Window) {
        if self.windows[app.index()] != Window::Closed {
            self.windows[app.index()] = state;
        }
        if self.maximized == Some(app) {
            self.maximized = None;
        }
    }

    pub fn apply(&mut self, command: WindowAction) {
        match command {
            WindowAction::Open { app } => self.open(app),
            WindowAction::Focus { app } => {
                if self.windows[app.index()] == Window::Visible {
                    self.focus(app);
                }
            }
            WindowAction::Task { app } => {
                if self.focused() == Some(app) {
                    self.hide(app, Window::Minimized);
                } else {
                    self.open(app);
                }
            }
            WindowAction::Minimize { app } => self.hide(app, Window::Minimized),
            WindowAction::Maximize { app } => {
                let was_maximized = self.maximized == Some(app);
                self.open(app);
                self.maximized = if was_maximized { None } else { Some(app) };
            }
            WindowAction::Close { app } => self.hide(app, Window::Closed),
            WindowAction::Tile => {
                self.maximized = None;
                for window in &mut self.windows {
                    if *window == Window::Minimized {
                        *window = Window::Visible;
                    }
                }
            }
        }
    }

    pub fn view(&self) -> DesktopView {
        DesktopView {
            windows: App::ALL
                .iter()
                .map(|&app| (app, self.windows[app.index()]))
                .collect(),
            focused: self.focused(),
            maximized: self.maximized,
        }
    }
}
