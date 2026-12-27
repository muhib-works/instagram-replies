' Runs replies.mjs without a console window; output goes to replies.log
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "cmd /c ""C:\Users\muhib.bakar\AppData\Local\nvm\v24.22.0\node.exe"" replies.mjs >> replies.log 2>&1", 0, True
