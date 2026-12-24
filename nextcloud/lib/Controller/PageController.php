<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Controller;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCA\HomeElectricalPlans\Service\Frame;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\NotFoundResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Util;

/**
 * Shows the app. It runs in a frame, so that its styles and those of Nextcloud do not get in each other's way.
 * The plans go through WebDAV, straight from the browser: shares, versions and the trash bin are those of Files.
 */
class PageController extends Controller {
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
		$response = new TemplateResponse(Application::APP_ID, 'main', ['frame' => $this->urls->linkToRoute('home_electrical_plans.page.frame', $file === null ? [] : ['file' => $file])]);
		$csp = new ContentSecurityPolicy();
		$csp->addAllowedFrameDomain("'self'");
		$response->setContentSecurityPolicy($csp);
		return $response;
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/frame')]
	public function frame(?int $file = null): DataDisplayResponse {
		return $this->frame->page($this->session->getUser() ?? throw new \RuntimeException('no user'), $file === null ? [] : ['file' => (string)$file]);
	}

	/** The rules, the catalogue and the translations: not every web server hands out the .yaml and .json files of an app. Nothing of a user, so also for the page in the app of a phone. */
	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/data/{name}', requirements: ['name' => '[a-z_]+'])]
	public function data(string $name): Response {
		$file = $this->frame->folder() . '/data/' . $name;
		if (preg_match('/^[a-z_]+$/D', $name) !== 1 || !is_file($file)) {
			return new NotFoundResponse();
		}
		return new DataDisplayResponse((string)file_get_contents($file), 200, ['Content-Type' => 'text/plain; charset=utf-8']);
	}
}
