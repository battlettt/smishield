import Foundation
#if canImport(IdentityLookup)
import IdentityLookup
import SmishieldCore

/// On-device iOS SMS filter extension for Settings -> Messages -> Unknown & Spam.
///
/// Runs 100% offline using the bundled `model.json` and `SmishieldCore`.
/// No message text, sender ID, or telemetry ever leaves the device.
final class MessageFilterExtension: ILMessageFilterExtension {}

extension MessageFilterExtension: ILMessageFilterQueryHandling {
    private static let sharedClassifier: SmishieldClassifier? = {
        let bundle = Bundle(for: MessageFilterExtension.self)
        guard let url = bundle.url(forResource: "model", withExtension: "json") else {
            return nil
        }
        return try? SmishieldClassifier(contentsOf: url)
    }()

    func handle(
        _ queryRequest: ILMessageFilterQueryRequest,
        context: ILMessageFilterExtensionContext,
        completion: @escaping (ILMessageFilterQueryResponse) -> Void
    ) {
        let response = ILMessageFilterQueryResponse()
        response.action = offlineAction(for: queryRequest)
        completion(response)
    }

    private func offlineAction(for queryRequest: ILMessageFilterQueryRequest) -> ILMessageFilterAction {
        guard let classifier = Self.sharedClassifier else {
            return .allow
        }
        let decision = classifier.evaluateFilterDecision(messageBody: queryRequest.messageBody)
        switch decision {
        case .junk:
            return .junk
        case .allow:
            return .allow
        }
    }
}
#endif
