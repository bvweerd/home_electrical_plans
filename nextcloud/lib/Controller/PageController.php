<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Controller;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCA\HomeElectricalPlans\Service\Frame;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Util;

/**
 * Shows the app. It runs in a frame, so that its styles and those of Nextcloud do not get in each other's way.
 * The plans go through WebDAV, straight from the browser: shares, versions and the trash bin are those of Files.
 * This file is the same in every app (npm run common).
 */
class PageController extends Controller {
	private const TYPES = ['json' => 'application/json; charset=utf-8', 'yaml' => 'text/plain; charset=utf-8', 'html' => 'text/plain; charset=utf-8', 'gz' => 'application/octet-stream'];

	public function __construct(
		IRequest $request,
		private Frame $frame,
		private IURLGenerator $urls,
		private IUserSession $session,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/')]
	public function index(?int $file = null): TemplateResponse {
		Util::addStyle(Application::APP_ID, 'frame');
		$response = new TemplateResponse(Application::APP_ID, 'main', ['frame' => $this->urls->linkToRoute(Application::APP_ID . '.page.frame', $file === null ? [] : ['file' => $file])]);
		$csp = new ContentSecurityPolicy();
		$csp->addAllowedFrameDomain("'self'");
		$response->setContentSecurityPolicy($csp);
		$response->setFeaturePolicy($this->frame->features());
		return $response;
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/frame')]
	public function frame(?int $file = null): DataDisplayResponse {
		return $this->frame->page($this->session->getUser() ?? throw new \RuntimeException('no user'), $file === null ? [] : ['file' => (string)$file]);
	}

	/**
	 * The data and the translations: not every web server hands out these kinds of files of an app. The version is in the address, so the
	 * browser may keep them. Nothing of a user, so also for the page in the app of a phone.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/data/{version}/{path}', requirements: ['path' => '[A-Za-z0-9/_-]+\.(json|yaml|html|traineddata\.gz)'])]
	public function data(string $version, string $path): DataDisplayResponse {
		$folder = realpath($this->frame->folder());
		$file = realpath($folder . '/' . $path);
		$type = self::TYPES[pathinfo($path, PATHINFO_EXTENSION)] ?? null;
		if ($version !== $this->frame->version() || $folder === false || $file === false || $type === null || !str_starts_with($file, $folder . '/')) {
			return new DataDisplayResponse('', Http::STATUS_NOT_FOUND);
		}
		$response = new DataDisplayResponse((string)file_get_contents($file), Http::STATUS_OK, ['Content-Type' => $type]);
		$response->cacheFor(30 * 24 * 3600, false, true);
		return $response;
	}
}
