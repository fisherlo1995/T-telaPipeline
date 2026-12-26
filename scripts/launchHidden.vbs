Option Explicit
' TELA 隱藏背景啟動器：所有 TELA 生成（shotQueue / telaGenerate / server / watchdog）一律用本腳本啟動，
' 不可開可見命令行視窗（用戶關掉窗口會連帶殺死子進程）。
' 用法：wscript.exe //B //Nologo launchHidden.vbs "<要執行的 .cmd 絕對路徑>" ["<另一個 .cmd>" ...]
Dim sh, a
Set sh = CreateObject("WScript.Shell")
For Each a In WScript.Arguments
  sh.Run """" & a & """", 0, False
Next