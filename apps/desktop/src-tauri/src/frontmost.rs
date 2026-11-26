//! Frontmost application identity — name + stable id, never a window title.
//!
//! macOS reads on-screen windows via CoreGraphics and skips Tickr's own
//! process, so glancing at the tracker still records the app underneath.
//! Window titles are never read (no Accessibility permission). Windows uses
//! the foreground process image name. Anywhere else returns `None`.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct FrontmostApp {
    /// Bundle identifier on macOS when known, otherwise the owner name.
    /// Lowercase executable file name on Windows.
    pub id: String,
    pub name: String,
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_char, c_void, CStr, CString};

    use super::FrontmostApp;

    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
    const K_CF_NUMBER_SINT32_TYPE: i32 = 3;
    const ON_SCREEN_EXCLUDE_DESKTOP: u32 = (1 << 0) | (1 << 4);

    #[link(name = "CoreGraphics", kind = "framework")]
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const c_void;
        fn CFRelease(cf: *const c_void);
        fn CFArrayGetCount(the_array: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(the_array: *const c_void, idx: isize) -> *const c_void;
        fn CFDictionaryGetValue(the_dict: *const c_void, key: *const c_void) -> *const c_void;
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            c_str: *const c_char,
            encoding: u32,
        ) -> *const c_void;
        fn CFNumberGetValue(number: *const c_void, the_type: i32, value_ptr: *mut c_void) -> u8;
        fn CFStringGetCString(
            the_string: *const c_void,
            buffer: *mut c_char,
            buffer_size: isize,
            encoding: u32,
        ) -> u8;
    }

    struct Cf(*const c_void);
    impl Drop for Cf {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn cfstr(s: &str) -> Cf {
        let c = CString::new(s).expect("key");
        Cf(unsafe {
            CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), K_CF_STRING_ENCODING_UTF8)
        })
    }

    fn cfstring_to_string(s: *const c_void) -> Option<String> {
        if s.is_null() {
            return None;
        }
        let mut buf = [0i8; 1024];
        let ok = unsafe {
            CFStringGetCString(
                s,
                buf.as_mut_ptr(),
                buf.len() as isize,
                K_CF_STRING_ENCODING_UTF8,
            )
        };
        if ok == 0 {
            return None;
        }
        unsafe { CStr::from_ptr(buf.as_ptr()) }
            .to_str()
            .ok()
            .map(str::to_string)
            .filter(|text| !text.is_empty())
    }

    fn cfnumber_i32(n: *const c_void) -> Option<i32> {
        if n.is_null() {
            return None;
        }
        let mut v: i32 = 0;
        let ok = unsafe {
            CFNumberGetValue(
                n,
                K_CF_NUMBER_SINT32_TYPE,
                &mut v as *mut i32 as *mut c_void,
            )
        };
        (ok != 0).then_some(v)
    }

    pub fn current() -> Option<FrontmostApp> {
        unsafe {
            let info = CGWindowListCopyWindowInfo(ON_SCREEN_EXCLUDE_DESKTOP, 0);
            if info.is_null() {
                return None;
            }
            let _info = Cf(info);
            let key_name = cfstr("kCGWindowOwnerName");
            let key_pid = cfstr("kCGWindowOwnerPID");
            let key_layer = cfstr("kCGWindowLayer");
            let self_pid = std::process::id() as i32;
            let count = CFArrayGetCount(info);
            for i in 0..count {
                let dict = CFArrayGetValueAtIndex(info, i);
                if dict.is_null() {
                    continue;
                }
                let layer = cfnumber_i32(CFDictionaryGetValue(dict, key_layer.0)).unwrap_or(0);
                if layer != 0 {
                    continue;
                }
                let Some(pid) = cfnumber_i32(CFDictionaryGetValue(dict, key_pid.0)) else {
                    continue;
                };
                if pid <= 0 || pid == self_pid {
                    continue;
                }
                let Some(name) = cfstring_to_string(CFDictionaryGetValue(dict, key_name.0)) else {
                    continue;
                };
                if name.eq_ignore_ascii_case("tickr") {
                    continue;
                }
                let id = name.clone();
                return Some(FrontmostApp { id, name });
            }
            None
        }
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use std::path::Path;

    use super::FrontmostApp;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> *mut core::ffi::c_void;
        fn GetWindowThreadProcessId(hwnd: *mut core::ffi::c_void, pid: *mut u32) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut core::ffi::c_void;
        fn QueryFullProcessImageNameW(
            handle: *mut core::ffi::c_void,
            flags: u32,
            buf: *mut u16,
            size: *mut u32,
        ) -> i32;
        fn CloseHandle(handle: *mut core::ffi::c_void) -> i32;
    }

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    pub fn current() -> Option<FrontmostApp> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return None;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return None;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut buf = vec![0u16; 32_768];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size);
            CloseHandle(handle);
            if ok == 0 || size == 0 {
                return None;
            }
            let path = OsString::from_wide(&buf[..size as usize]);
            let path = Path::new(&path);
            let name = path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Unknown".into());
            let id = path
                .file_name()
                .map(|s| s.to_string_lossy().to_lowercase())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| name.to_lowercase());
            Some(FrontmostApp { id, name })
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod imp {
    use super::FrontmostApp;

    pub fn current() -> Option<FrontmostApp> {
        None
    }
}

pub fn current() -> Option<FrontmostApp> {
    imp::current()
}
