import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

public final class KazimoPasteboardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KazimoPasteboard")

    AsyncFunction("copySecret") { (text: String, lifetimeSeconds: Double) in
      let expiry = Date().addingTimeInterval(lifetimeSeconds)
      UIPasteboard.general.setItems(
        [[UTType.utf8PlainText.identifier: text]],
        options: [.localOnly: true, .expirationDate: expiry]
      )
    }.runOnQueue(.main)

    AsyncFunction("pasteText") { () -> String? in
      UIPasteboard.general.string
    }.runOnQueue(.main)
  }
}
