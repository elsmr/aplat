use crate::trace;

/// Runs steps at a fixed rate and measures the rate that was really reached.
pub struct Frames {
    period_us: u32,
    window_start_us: u32,
    next_due_us: u32,
    in_window: u32,
    pub late: u32,
}

impl Frames {
    pub fn per_second(rate: u32) -> Self {
        let now = trace::now_us();
        Self {
            period_us: 1_000_000 / rate,
            window_start_us: now,
            next_due_us: now,
            in_window: 0,
            late: 0,
        }
    }

    /// Waits for the start of the next frame.
    pub fn wait(&mut self) {
        let late_us = trace::now_us().wrapping_sub(self.next_due_us) as i32;
        if late_us > self.period_us as i32 {
            self.late += 1;
            self.next_due_us = trace::now_us();
        }
        while (trace::now_us().wrapping_sub(self.next_due_us) as i32) < 0 {}
        self.next_due_us = self.next_due_us.wrapping_add(self.period_us);
        self.in_window += 1;
    }

    /// Returns the frames per second since the last measurement, once per `window_us`.
    pub fn measure(&mut self, window_us: u32) -> Option<u32> {
        let now = trace::now_us();
        let elapsed = now.wrapping_sub(self.window_start_us);
        (elapsed >= window_us).then(|| {
            let rate = (self.in_window * 1_000_000 + elapsed / 2) / elapsed;
            self.window_start_us = now;
            self.in_window = 0;
            rate
        })
    }
}
