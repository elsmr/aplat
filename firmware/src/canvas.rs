use it8951::Area;

/// Black and white picture in memory, eight pixels per byte, the left one in the high bit, 1 for
/// white.
pub struct Canvas<'a> {
    cells: &'a mut [u8],
    width: u16,
}

impl<'a> Canvas<'a> {
    /// * `cells` - one byte per eight pixels
    /// * `width` - a multiple of 8
    pub fn new(cells: &'a mut [u8], width: u16) -> Self {
        Self { cells, width }
    }

    pub fn cells(&self) -> &[u8] {
        self.cells
    }

    pub fn clear(&mut self) {
        self.cells.fill(0xFF);
    }

    /// Fills a rectangle with round corners; a radius of half its height makes a circle or pill.
    pub fn fill(&mut self, area: Area, radius: u16, is_black: bool) {
        (0..area.height).for_each(|row| {
            let from_edge = row.min(area.height - 1 - row);
            let up = u32::from(radius.saturating_sub(from_edge));
            let radius = u32::from(radius);
            let inset = (radius - (radius * radius - up * up).isqrt()) as u16;
            self.line(
                area.y + row,
                area.x + inset,
                area.x + area.width - inset,
                is_black,
            );
        });
    }

    /// * `is_black` - told x and y within the area
    pub fn draw(&mut self, area: Area, is_black: impl Fn(u16, u16) -> bool) {
        (0..area.height)
            .flat_map(|y| (0..area.width).map(move |x| (x, y)))
            .filter(|&(x, y)| is_black(x, y))
            .for_each(|(x, y)| self.line(area.y + y, area.x + x, area.x + x + 1, true));
    }

    fn line(&mut self, y: u16, from: u16, to: u16, is_black: bool) {
        let columns = usize::from(self.width / 8);
        let row = usize::from(y) * columns;
        let last = usize::from(to).div_ceil(8).min(columns);
        (usize::from(from / 8)..last).for_each(|column| {
            let start = usize::from(from).saturating_sub(column * 8).min(8);
            let end = usize::from(to).saturating_sub(column * 8).min(8);
            let bits = ((0xFF_u16 >> start) & !(0xFF_u16 >> end)) as u8;
            if let Some(cell) = self.cells.get_mut(row + column) {
                *cell = if is_black {
                    *cell & !bits
                } else {
                    *cell | bits
                };
            }
        });
    }
}
