#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u16)]
pub enum Command {
    Run = 0x0001,
    ReadRegister = 0x0010,
    WriteRegister = 0x0011,
    TriggerMemoryRead = 0x0012,
    StartMemoryRead = 0x0013,
    WriteMemory = 0x0014,
    EndMemoryBurst = 0x0015,
    LoadArea = 0x0021,
    EndLoad = 0x0022,
    DisplayAndWait = 0x0034,
    DisplayFrom = 0x0037,
    PanelPower = 0x0038,
    Vcom = 0x0039,
    ReadFlash = 0x004A,
    Temperature = 0x0040,
    DeviceInfo = 0x0302,
}
