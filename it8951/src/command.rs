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
    Vcom = 0x0039,
    DeviceInfo = 0x0302,
}
