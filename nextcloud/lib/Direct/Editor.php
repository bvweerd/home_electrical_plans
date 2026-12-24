<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Direct;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\Response;
use OCP\DirectEditing\IEditor;
use OCP\DirectEditing\IToken;
use OCP\IL10N;
use OCP\IURLGenerator;

/**
 * Lets the Nextcloud apps for Android and iOS open a plan by tapping its file, and make a new one with +.
 * Those apps show a web page without a session; the page gets a key of its own (Keys.php).
 */
class Editor implements IEditor {
	public function __construct(
		private IL10N $l,
		private IURLGenerator $urls,
		private Keys $keys,
		private Creator $creator,
	) {
	}

	public function getId(): string {
		return Application::APP_ID;
	}

	public function getName(): string {
		return $this->l->t(Application::NAME);
	}

	public function getMimetypes(): array {
		return [Application::MIME];
	}

	public function getMimetypesOptional(): array {
		return [];
	}

	public function getCreators(): array {
		return [$this->creator];
	}

	public function isSecure(): bool {
		return false;
	}

	/** The token of Nextcloud opens a page once; ours can be loaded again. */
	public function open(IToken $token): Response {
		$key = $this->keys->give($token->getUser(), $token->getFile()->getId());
		return new RedirectResponse($this->urls->linkToRouteAbsolute(Application::APP_ID . '.direct.page', ['planKey' => $key]));
	}
}
