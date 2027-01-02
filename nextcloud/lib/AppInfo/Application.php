<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\AppInfo;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\HomeElectricalPlans\Direct\Listener;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\DirectEditing\RegisterDirectEditorEvent;
use OCP\Files\Events\Node\NodeCopiedEvent;
use OCP\Files\Events\Node\NodeCreatedEvent;
use OCP\Files\Events\Node\NodeRenamedEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;

class Application extends App implements IBootstrap {
	public const APP_ID = 'home_electrical_plans';
	/** The end of the file names, and the file type that Nextcloud gives them (Direct/Listener.php). */
	public const EXT = '.elplan.json', MIME = 'application/x-elplan';
	/** The folder with pictures beside the plans, if this app has one. */
	public const PHOTOS = '';
	/** Texts of l10n/. */
	public const NAME = 'Electrical plans', NEW = 'New electrical plan', OPEN = 'Open in Electrical plans';

	/** The folder of index.html in the site, and the public site: a share link holds the whole plan after the #, so it opens there, without an account here. */
	public const HOME = 'app', SHARE = 'https://bvweerd.github.io/home_electrical_plans/app/';
	/**
	 * Other hosts: those that scripts come from, and those that the app asks something. To import a drawing the browser gets pdf.js and
	 * Tesseract from jsDelivr, in the versions that ui/importer.js names; the drawing itself stays in the browser.
	 */
	public const LIBRARIES = ['https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/', 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/'];
	public const CONNECT = ['https://cdn.jsdelivr.net/npm/'];
	/** Does the app ask the browser for the position? */
	public const PLACE = false;
	/** Addresses of this server that the app needs besides the usual ones: name => route. */
	public const ROUTES = [];

	public function __construct(array $urlParams = []) {
		parent::__construct(self::APP_ID, $urlParams);
	}

	public function register(IRegistrationContext $context): void {
		foreach ([RegisterDirectEditorEvent::class, LoadAdditionalScriptsEvent::class, NodeWrittenEvent::class, NodeCreatedEvent::class, NodeRenamedEvent::class, NodeCopiedEvent::class] as $event) {
			$context->registerEventListener($event, Listener::class);
		}
	}

	public function boot(IBootContext $context): void {
	}
}
